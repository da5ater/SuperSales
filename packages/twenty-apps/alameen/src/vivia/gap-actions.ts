import { AREA, LISTING, MEDIA, PROPERTY, uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { FINISHINGS, LICENCE_STATUSES } from 'src/objects/property.object';
import { type ViewerAccess } from 'src/roles/viewer';
import { type Checklist, type GapOption, type RepairResult } from 'src/vivia/checklist';
import { sameUpdate } from 'src/vivia/update-guards';
import { type MediaRow } from 'src/vivia/media';

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'updateByValue' | 'gql'>;
type Choice = { id: string; name: string };
type Candidate = MediaRow & Choice & { updatedAt: string };
type Request = { field?: unknown; value?: unknown; prior?: unknown; propertyId?: unknown; action?: unknown };
type Result = RepairResult | 'saved';
const linked = { AREA: 'area', SIZE: 'sizeM2', FINISHING: 'finishing', PAPERS: 'licenceStatus' } as const;
const direct = { PROPERTY: 'property', PRICE: 'askingPrice', CONFIRMED: 'lastConfirmedAt' } as const;
const number = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const stale = { ok: false, reason: 'changed' } as const;
const denied = { ok: false, reason: 'access' } as const;
const invalid = { ok: false, reason: 'invalid' } as const;
const toChoices = (rows: readonly (readonly [string, string, string])[]) => rows.map(([id, name]) => ({ id, name }));

export const repairGap = async (api: Api, viewer: ViewerAccess, before: Checklist, request: Request, now: Date): Promise<Result> => {
  const gap = (before.viviaMissing ?? []).find((item) => item === request.field);
  if (!gap || request.propertyId !== before.propertyId) return stale;
  const selecting = request.action === 'options';
  const options = (items: GapOption[], version: string, canUpload = false): RepairResult =>
    ({ ok: true, saved: false, checked: false, checklist: before, options: { items, version, canUpload } });
  const { value, prior } = request;
  const listingFilter = `{ id: { eq: "${before.id}" } }`;
  if (gap.startsWith('SHOT_') || gap === 'FIVE_PHOTOS' || gap === 'EDITED_VIDEO') {
    const video = gap === 'EDITED_VIDEO';
    const shot = gap.startsWith('SHOT_') ? gap.slice(5) : null;
    const kind = video ? 'VIDEO' : 'PHOTO';
    if (![MEDIA.field.visibility, MEDIA.field.kind, MEDIA.field.stage, MEDIA.field.file, MEDIA.field.listing, MEDIA.field.shot, MEDIA.field.name]
      .every((field) => viewer.canUpdateField(MEDIA.object, field))) return denied;
    // UPLOAD_FILE is workspace-wide. Editing an already attached clip only needs
    // the existing media rights. Never prepare an upload the caller cannot finish.
    const canUpload = viewer.canUploadFiles === true;
    if (request.action === 'prepareMedia' && !canUpload) return denied;
    const rows = await api.readAll<Candidate>('medias', 'id updatedAt name listingId visibility kind stage shot checksum deletedAt file { fileId }',
      `{ listingId: { eq: "${before.id}" }, kind: { eq: ${kind} }, visibility: { eq: INTERNAL } }`);
    const candidates = rows.filter((m) => m.listingId === before.id && m.kind === kind && m.visibility === 'INTERNAL' &&
      m.deletedAt === null && m.shot !== 'PAPERS' && (!shot || shot === m.shot) && (!video || ['EDITED', 'PUBLISHED'].includes(m.stage)));
    const available = (m: Candidate) => !!m.checksum?.trim() && !!m.file?.length;
    if (selecting) return options(candidates.filter((m) => canUpload || available(m))
      .map((m) => ({ id: m.id, name: m.name, version: m.updatedAt, usable: available(m) })), '', canUpload);
    if (request.action === 'prepareMedia') {
      const pending = candidates.find((m) => !m.file?.length);
      if (pending) return { ok: true, checklist: before, checked: false, saved: false, mediaId: pending.id };
      const id = uid(`repair.${before.id}.${gap}.${before.viviaCheckedAt}.${candidates.length}`);
      const data = { id, listingId: before.id, name: video ? 'فيديو متعدل للمراجعة' : 'صورة للمراجعة', kind, stage: 'EDITED', shot, visibility: 'INTERNAL' };
      const created = await api.gql<{ createMedia: { id: string } }>('mutation($data: MediaCreateInput!) { createMedia(data: $data) { id } }', { data });
      return { ok: true, checklist: before, checked: false, saved: false, mediaId: created.createMedia.id };
    }
    const selected = candidates.find((m) => m.id === value && m.updatedAt === prior);
    if (!selected || !available(selected)) return stale;
    const guard = `listingId: { eq: "${before.id}" } visibility: { eq: INTERNAL } ${sameUpdate(selected.updatedAt)} kind: { eq: ${kind} } checksum: { eq: ${JSON.stringify(selected.checksum)} }`;
    return await api.updateByValue('Media', 'Medias', [{ id: selected.id, value: 'PUBLIC' }], (visibility) => ({ visibility }), guard) === 1 ? 'saved' : stale;
  }

  if (request.action === 'prepareMedia') return invalid;
  const onProperty = gap in linked;
  if (!onProperty && !(gap in direct)) return invalid;
  const field = onProperty ? linked[gap as keyof typeof linked] : direct[gap as keyof typeof direct];
  const object = onProperty ? PROPERTY : LISTING;
  const target = onProperty ? before.propertyId : before.id;
  if (!target || !viewer.canUpdateField(object.object, object.field[field as keyof typeof object.field])) return denied;
  const [row] = await api.readAll<{ updatedAt: string }>(onProperty ? 'properties' : 'listings', 'id updatedAt', `{ id: { eq: "${target}" } }`);
  if (!row) return stale;
  const choices: Choice[] = [];
  if (gap === 'AREA' || gap === 'PROPERTY') {
    if (!viewer.canRead(gap === 'AREA' ? AREA.object : PROPERTY.object)) return denied;
    choices.push(...await api.readAll<Choice>(gap === 'AREA' ? 'areas' : 'properties', 'id name'));
  }
  if (gap === 'FINISHING') choices.push(...toChoices(FINISHINGS));
  if (gap === 'PAPERS') choices.push(...toChoices(LICENCE_STATUSES));
  if (selecting) return options(choices, row.updatedAt);
  if (!prior || row.updatedAt !== prior) return stale;
  if (gap === 'PRICE' || gap === 'SIZE') {
    if (!number(value) || Number(value) > (gap === 'PRICE' ? Number.MAX_SAFE_INTEGER / 1e6 : 2147483647)) return invalid;
  } else if (gap === 'CONFIRMED' ? value !== true : !choices.some((choice) => choice.id === value)) return invalid;
  const data = gap === 'PRICE' ? { askingPrice: { amountMicros: Number(value) * 1e6, currencyCode: 'EGP' } }
    : gap === 'CONFIRMED' ? { lastConfirmedAt: now.toISOString() }
    : { [gap === 'PROPERTY' || gap === 'AREA' ? field + 'Id' : field]: value };
  if (onProperty) {
    const [link] = await api.readAll<{ propertyId: string }>('listings', 'id propertyId', listingFilter);
    if (link?.propertyId !== target) return stale;
  }
  const written = await api.updateByValue(onProperty ? 'Property' : 'Listing', onProperty ? 'Properties' : 'Listings',
    [{ id: target, value: data }], (patch) => patch, sameUpdate(row.updatedAt));
  return written === 1 ? 'saved' : stale;
};
