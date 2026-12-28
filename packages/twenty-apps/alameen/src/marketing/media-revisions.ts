import { createHash, createHmac, randomUUID } from 'node:crypto';

import { createRequire } from 'node:module';

import type Sharp from 'sharp';
import { validate as isUuid } from 'uuid';

import { LISTING, MARKETING_CAMPAIGN, MEDIA, MEDIA_B99 } from 'src/ids';
import { type createApi, guardOn } from 'src/jobs/api';
import { type ApprovedExport, type Asset, type Cut, type Edit, type MediaReply, type MediaRequest } from 'src/marketing/media-contract';
import { createRenderedMedia } from 'src/marketing/render-cut';
import { createMp4Probe } from 'src/posts/mp4-probe';
import { FACEBOOK, videoFit } from 'src/posts/specs';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Version = Cut & { sourceFiles: string[]; exportFile: string | null };
type History = { cuts: Version[]; selected: string | null; approval: string | null };
type Card = { id: string; listingId: string; mediaHistory: History | null; mediaRevision: number; updatedAt: string };
type Library = { card: Card; history: History; media: Asset[] };
type MediaRow = Omit<Asset, 'fileId' | 'url'> & {
  listingId: string | null;
  propertyId: string | null;
  postId: string | null;
  visibility: string;
  file: { fileId: string; url: string }[] | null;
};

const fields = MARKETING_CAMPAIGN.field;
const mediaFields = [MEDIA.field.kind, MEDIA.field.file, MEDIA.field.name, MEDIA.field.stage, MEDIA.field.visibility,
  MEDIA.field.listing, MEDIA.field.property, MEDIA.field.durationSeconds, MEDIA_B99.post];
export const mayEditMedia = (viewer: ViewerAccess) =>
  mayRead(viewer, [MARKETING_CAMPAIGN.object, MEDIA.object, LISTING.object], [
    ...[fields.listing, fields.mediaHistory, fields.mediaRevision].map((field) => ({ object: MARKETING_CAMPAIGN.object, field })),
    ...mediaFields.map((field) => ({ object: MEDIA.object, field })),
    { object: LISTING.object, field: LISTING.field.property },
    { object: LISTING.object, field: LISTING.field.status },
  ]) && [fields.mediaHistory, fields.mediaRevision].every((field) => viewer.canUpdateField(MARKETING_CAMPAIGN.object, field));

const load = async (api: Api, campaignId: string): Promise<Library | null> => {
  if (!isUuid(campaignId)) return null;
  const [card] = await api.readWhereIn<Card>('marketingCampaigns', 'id listingId mediaHistory mediaRevision updatedAt', 'id', [campaignId]);
  if (!card?.listingId) return null;
  const [listing] = await api.readWhereIn<{ id: string; propertyId: string | null }>(
    'listings', 'id propertyId', 'id', [card.listingId], 'status: { eq: AVAILABLE }',
  );
  if (!listing) return null;
  const property = listing.propertyId ? `, { propertyId: { eq: "${listing.propertyId}" }, listingId: { is: NULL } }` : '';
  const rows = await api.readAll<MediaRow>('medias',
    'id name listingId propertyId postId kind visibility stage file { fileId url } durationSeconds',
    `{ or: [{ listingId: { eq: "${listing.id}" } }${property}], visibility: { eq: INTERNAL } }`,
  );
  const media: Asset[] = [];
  for (const row of rows) {
    const { id, name, kind, stage, file, durationSeconds } = row;
    if (row.postId || row.visibility !== 'INTERNAL' || !file?.[0]?.url || !file[0].fileId ||
      (row.listingId !== listing.id && (row.listingId || !listing.propertyId || row.propertyId !== listing.propertyId)) ||
      (kind !== 'VIDEO' && kind !== 'PHOTO') || (stage !== 'RAW' && stage !== 'EDITED')) continue;
    media.push({ id, name: name || id, kind, stage, durationSeconds, fileId: file[0].fileId, url: file[0].url });
  }
  return { card, history: card.mediaHistory ?? { cuts: [], selected: null, approval: null }, media };
};

const sourceFiles = (edit: Edit, media: Asset[]) => {
  if (!edit || !Array.isArray(edit.shots) || !edit.shots.length || edit.shots.length > 8 ||
    !Array.isArray(edit.photos) || edit.photos.length > 100 ||
    typeof edit.subtitle !== 'string' || edit.subtitle.length > 150 || edit.subtitle.includes('\0') || /[{}\\]|\r(?!\n)/u.test(edit.subtitle) ||
    ![edit.start, edit.end, edit.cover].every(Number.isFinite) || edit.start < 0 ||
    edit.end - edit.start < 0.1 || edit.end - edit.start > FACEBOOK.reelMaxSeconds ||
    edit.cover < edit.start || edit.cover >= edit.end) return null;
  const ids = [...edit.shots, ...edit.photos];
  if (new Set(ids).size !== ids.length) return null;
  const files: string[] = [];
  for (const [index, id] of ids.entries()) {
    const asset = media.find((item) => item.id === id);
    if (!asset || (index < edit.shots.length ? asset.kind !== 'VIDEO' || asset.stage !== 'RAW' : asset.kind !== 'PHOTO')) return null;
    files.push(asset.fileId);
  }
  return files;
};

const fingerprint = async (api: Api, asset: Asset, probe?: ReturnType<typeof createMp4Probe>) => {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of await api.download(asset.url) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > FACEBOOK.maxVideoBytes) return null;
    hash.update(chunk);
    probe?.push(chunk);
  }
  return size ? hash.digest('hex') : null;
};

const inspectVideo = async (api: Api, asset: Asset) => {
  const probe = createMp4Probe();
  const sha256 = await fingerprint(api, asset, probe);
  if (!sha256) return null;
  const info = probe.result();
  if (!info?.video || !info.durationSeconds) return null;
  if (asset.stage === 'EDITED' && videoFit(info.video.width, info.video.height, info.durationSeconds) !== 'REEL') return null;
  return { sha256, duration: info.durationSeconds };
};

const fitsFootage = async (api: Api, edit: Edit, media: Asset[]) => {
  let duration = 0;
  for (const id of edit.shots) {
    const asset = media.find((item) => item.id === id);
    const info = asset && await inspectVideo(api, asset);
    if (!info) return false;
    duration += info.duration;
  }
  return edit.end <= duration;
};

const original = (cut: Version, media: Asset[]) => {
  const files = sourceFiles(cut, media);
  return files && JSON.stringify(files) === JSON.stringify(cut.sourceFiles);
};

const distinctExport = async (api: Api, asset: Asset, media: Asset[], edit: Edit) => {
  const video = await inspectVideo(api, asset);
  if (!video || Math.abs(video.duration - (edit.end - edit.start)) > 0.1) return null;
  const { sha256 } = video;
  for (const shot of media) {
    if (shot.kind !== 'VIDEO' || shot.stage !== 'RAW') continue;
    if (shot.fileId === asset.fileId) return null;
    const source = await fingerprint(api, shot);
    if (!source || source === sha256) return null;
  }
  return sha256;
};

const exported = (cut: Version, media: Asset[]) => media.find((item) =>
  item.id === cut.exportId && item.fileId === cut.exportFile && item.stage === 'EDITED' && item.kind === 'VIDEO');

const videoInputs = (cut: Version) => JSON.stringify([
  cut.shots, cut.sourceFiles.slice(0, cut.shots.length), cut.start, cut.end, cut.cover, cut.subtitle,
]);

const approvalPayload = (card: Card, cut: Version) => JSON.stringify([
  process.env.APPLICATION_ID, card.id, card.listingId, card.mediaRevision,
  cut.id, cut.parentId, cut.shots, cut.photos, cut.sourceFiles, cut.start, cut.end, cut.cover,
  cut.subtitle, cut.exportId, cut.exportFile, cut.sha256,
]);

const seal = (card: Card, cut: Version) => {
  const key = process.env.MEDIA_APPROVAL_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) return null;
  return createHmac('sha256', Buffer.from(key, 'hex')).update(approvalPayload(card, cut)).digest('hex');
};

const imageDigest = async (api: Api, photo: Asset) => {
  const hash = createHash('sha256');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of await api.download(photo.url) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > FACEBOOK.maxPhotoBytes) return null;
    chunks.push(chunk);
    hash.update(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (!/^(ffd8ff|89504e470d0a1a0a|474946383[79]61|52494646.{8}57454250)/.test(bytes.subarray(0, 12).toString('hex'))) return null;
  const sharp: typeof Sharp = createRequire(import.meta.url)('sharp');
  const decoded = await sharp(bytes, { limitInputPixels: 50_000_000 }).resize(1, 1).raw().toBuffer().catch(() => null);
  return decoded ? hash.digest('hex') : null;
};

const approvedPhotos = async (api: Api, cut: Version, media: Asset[]) => {
  const selected = media.filter((item) => item.kind === 'PHOTO' && item.stage === 'EDITED' && cut.photos.includes(item.id));
  if (!selected.length) return [];
  const privateFiles = new Set<string>();
  for (const source of media) {
    if (source.kind !== 'PHOTO' || source.stage !== 'RAW') continue;
    const hash = await fingerprint(api, source);
    if (!hash) return [];
    privateFiles.add(source.fileId);
    privateFiles.add(hash);
  }
  const photos = [];
  for (const asset of selected) {
    const { id, fileId, name, url } = asset;
    const sha256 = await imageDigest(api, asset);
    if (sha256 && !privateFiles.has(fileId) && !privateFiles.has(sha256)) photos.push({ id, fileId, name, url, sha256 });
  }
  return photos;
};

const rawFiles = (media: Asset[]) => media.filter((item) => item.stage === 'RAW')
  .map(({ id, kind, fileId }) => JSON.stringify([id, kind, fileId])).sort();

export type ApprovedMedia = { reel: ApprovedExport; photos: Awaited<ReturnType<typeof approvedPhotos>> };

const approved = async (api: Api, { card, history, media }: Library, includePhotos = false): Promise<ApprovedMedia | null> => {
  const cut = history.cuts.find(({ id }) => id === history.selected);
  if (!history.approval || !cut?.sha256 || seal(card, cut) !== history.approval) return null;
  const asset = exported(cut, media);
  if (!asset || !original(cut, media) || await distinctExport(api, asset, media, cut) !== cut.sha256) return null;
  const photos = includePhotos ? await approvedPhotos(api, cut, media) : [];
  const fresh = await load(api, card.id);
  const current = fresh?.history.cuts.find(({ id }) => id === fresh.history.selected);
  if (!fresh || !current || fresh.history.approval !== history.approval ||
    seal(fresh.card, current) !== history.approval || !original(current, fresh.media) || !exported(current, fresh.media)) return null;
  if (JSON.stringify(rawFiles(media)) !== JSON.stringify(rawFiles(fresh.media))) throw Error('Private sources changed during verification');
  return {
    reel: {
      campaignId: card.id, listingId: card.listingId, revision: card.mediaRevision,
      cutId: cut.id, exportId: asset.id, sha256: cut.sha256, url: asset.url,
    },
    photos: photos.filter((photo) => fresh.media.some((item) => item.id === photo.id && item.fileId === photo.fileId &&
      item.kind === 'PHOTO' && item.stage === 'EDITED')),
  };
};

export function approvedExport(api: Api, campaignId: string): Promise<ApprovedExport | null>;
export function approvedExport(api: Api, campaignId: string, includePhotos: true): Promise<ApprovedMedia | null>;
export async function approvedExport(api: Api, campaignId: string, includePhotos = false) {
  const library = await load(api, campaignId);
  const result = library && await approved(api, library, includePhotos);
  return includePhotos ? result : result?.reel ?? null;
}

const state = async (api: Api, library: Library): Promise<MediaReply> => {
  const { card, history, media } = library;
  const cuts = history.cuts.map(({ sourceFiles: _sources, exportFile: _file, ...cut }) => cut);
  return { ok: true, state: {
    revision: card.mediaRevision, selected: history.selected, cuts, media,
    approved: (await approved(api, library))?.reel.cutId ?? null,
  } };
};

const conflict = { ok: false, reason: 'conflict' } as const;
const invalid = { ok: false, reason: 'invalid' } as const;
const unavailable = { ok: false, reason: 'unavailable' } as const;
const forbidden = { ok: false, reason: 'forbidden' } as const;

export const mediaRevisions = async (api: Api, viewer: ViewerAccess, request?: MediaRequest | null): Promise<MediaReply> => {
  if (!mayEditMedia(viewer)) return forbidden;
  if (!request || !isUuid(request.campaignId)) return invalid;
  try {
    if (request.action === 'preview') {
      const preview = await approvedExport(api, request.campaignId);
      return preview && preview.cutId === request.cutId && preview.revision === request.revision ? { ok: true, preview } : unavailable;
    }
    const library = await load(api, request.campaignId);
    if (!library) return unavailable;
    if (request.action === 'list') return await state(api, library);
    const { card, history } = library;
    if (request.revision !== card.mediaRevision) return conflict;
    const revision = card.mediaRevision + 1;
    let selected = history.cuts.find(({ id }) => id === history.selected);
    let approval: string | null = null;
    const cuts = [...history.cuts];
    if (request.action === 'save') {
      const files = sourceFiles(request.edit, library.media);
      if (!files || !await fitsFootage(api, request.edit, library.media)) return invalid;
      const { shots, photos, start, end, cover, subtitle } = request.edit;
      selected = { id: randomUUID(), parentId: history.selected, shots, photos, start, end, cover, subtitle,
        sourceFiles: files, exportId: null, exportFile: null, sha256: null };
      cuts.push(selected);
    } else if (request.action === 'restore') {
      selected = cuts.find(({ id }) => id === request.cutId);
      if (!selected) return invalid;
    } else if (request.action === 'approve') {
      if (!selected || selected.id !== request.cutId || !selected.sha256 || request.sha256 !== selected.sha256) return invalid;
      const asset = exported(selected, library.media);
      if (!asset || !original(selected, library.media) || await distinctExport(api, asset, library.media, selected) !== selected.sha256) return unavailable;
      approval = seal({ ...card, mediaRevision: revision }, selected);
      if (!approval) return { ok: false, reason: process.env.MEDIA_APPROVAL_KEY ? 'invalid' : 'setup' };
    } else if (request.action === 'export' || request.action === 'render') {
      if (!selected || !original(selected, library.media)) return unavailable;
      let mediaId: string;
      if (request.action === 'export') mediaId = request.mediaId;
      else {
        if (request.cutId !== selected.id) return conflict;
        if (!viewer.canUploadFiles || !viewer.canUpdate(MEDIA.object)) return forbidden;
        mediaId = await createRenderedMedia(api, card.listingId, selected, library.media);
        const fresh = await load(api, request.campaignId);
        if (!fresh || fresh.card.mediaRevision !== card.mediaRevision) return conflict;
        library.media = fresh.media;
      }
      const asset = library.media.find((item) => item.id === mediaId && item.stage === 'EDITED' && item.kind === 'VIDEO');
      if (!asset) return invalid;
      const sha256 = await distinctExport(api, asset, library.media, selected);
      if (!sha256) return invalid;
      if (sha256 === selected.sha256) return await state(api, library);
      const existing = cuts.find((cut) => cut.sha256 === sha256);
      if (existing && (existing.exportFile !== asset.fileId || existing.exportId !== mediaId ||
        videoInputs(existing) !== videoInputs(selected))) return conflict;
      if (selected.exportId) {
        selected = { ...selected, id: randomUUID(), parentId: selected.id };
        cuts.push(selected);
      }
      const index = cuts.indexOf(selected);
      selected = { ...selected, exportId: mediaId, exportFile: asset.fileId, sha256 };
      cuts[index] = selected;
    } else return invalid;

    const mediaHistory = { selected: selected.id, cuts, approval };
    const value = { mediaHistory, mediaRevision: revision };
    const guard = `mediaRevision: { eq: ${card.mediaRevision} } listingId: { eq: "${card.listingId}" } ${guardOn(card.updatedAt)}`;
    const written = await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id: card.id, value }], (data) => data, guard);
    if (!written) return conflict;
    return await state(api, { card: { ...card, ...value }, history: mediaHistory, media: library.media });
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
