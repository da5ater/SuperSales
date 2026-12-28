import { createHash, createHmac, randomUUID } from 'node:crypto';

import { validate as isUuid } from 'uuid';

import { LISTING, MARKETING_CAMPAIGN } from 'src/ids';
import { type createApi, guardOn, type Money } from 'src/jobs/api';
import { approvedExport, type ApprovedMedia, mayEditMedia } from 'src/marketing/media-revisions';
import { type Channel, type Release, type ReleaseCalendar, type ReleaseReply, type ReleaseRequest, type Slot } from 'src/marketing/release-contract';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Entry = {
  id: string;
  generation: number;
  slot: Slot;
  approval: null | 'STALE' | { seal: string; reservation: string | null };
};
type Cancellation = ReleaseCalendar['cancellations'][number] & { entryId: string };
type Plan = { entries: Entry[]; cancellations: Cancellation[] };
type Card = {
  id: string; name: string; listingId: string | null; updatedAt: string;
  mediaRevision: number; releaseRevision: number; releasePlan: Plan | null;
};
type Listing = {
  id: string; propertyId: string | null; status: string; updatedAt: string; dealType: string;
  askingPrice: Money; downPaymentPercent: number | null; installmentYears: number | null; negotiable: boolean;
};
type Creative = ApprovedMedia | { reel: null; photos: [] };
type Change = Exclude<ReleaseRequest, { action: 'list' }>;

const { object, field } = MARKETING_CAMPAIGN;
const planFields = [field.releaseRevision, field.releasePlan];
const listingFields = [LISTING.field.dealType, LISTING.field.askingPrice, LISTING.field.downPaymentPercent,
  LISTING.field.installmentYears, LISTING.field.negotiable, '58efa20b-8496-5a5d-ba8f-503ebfa7f9d6'];
const canPlan = (viewer: ViewerAccess) =>
  mayEditMedia(viewer) && mayRead(viewer, [object, LISTING.object], [
    ...[...planFields, 'f7431109-6bd6-59ad-8bfe-e941042331cc', '743a8e26-e41d-5632-9b5a-1bad4bcb052e'].map((field) => ({ object, field })),
    ...listingFields.map((field) => ({ object: LISTING.object, field })),
  ]) && planFields.every((id) => viewer.canUpdateField(object, id));

const channels: Record<Channel, 'manual' | 'disconnected'> = {
  FACEBOOK_PAGE: 'disconnected', INSTAGRAM: 'disconnected',
  TIKTOK: 'manual', FACEBOOK_GROUP: 'manual', WHATSAPP_STATUS: 'manual', MANUAL: 'manual',
};

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const instant = (cairo: string) => {
  if (typeof cairo !== 'string' || !/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(cairo)) return null;
  const matches = ['+02:00', '+03:00'].map((offset) => new Date(cairo + offset))
    .filter((time) => Number.isFinite(time.getTime()) && clock.format(time).replace(' ', 'T') === cairo);
  return matches.length === 1 ? matches[0] : null;
};

const validText = (text: string, limit: number) => typeof text === 'string' && text.trim() && text.length <= limit && !text.includes('\0');
const cleanSlot = (input: Slot) => {
  if (!input) return null;
  const { channel, account, format, photoId, copy, cairo } = input;
  if (typeof channel !== 'string' || !Object.prototype.hasOwnProperty.call(channels, channel) ||
    !validText(account, 160) || !validText(copy, 2200) || (instant(cairo)?.getTime() ?? 0) <= Date.now() ||
    !(format === 'REEL' ? photoId === null : format === 'PHOTO' && channel !== 'TIKTOK' && isUuid(photoId))) return null;
  return { channel, account: account.trim(), format, photoId, copy, cairo };
};

const terms = (listing: Listing, english: boolean) => {
  const { askingPrice, dealType, downPaymentPercent, installmentYears, negotiable } = listing;
  const price = askingPrice?.amountMicros == null ? (english ? 'No price' : 'السعر مش محدد')
    : `${Number(askingPrice.amountMicros) / 1e6} ${askingPrice.currencyCode ?? ''}`;
  return [
    dealType === 'SALE' ? (english ? 'Sale' : 'بيع') : (english ? 'Monthly rent' : 'إيجار شهري'), price,
    downPaymentPercent == null ? null : `${downPaymentPercent}% ${english ? 'down' : 'مقدم'}`,
    installmentYears == null ? null : `${installmentYears} ${english ? 'years' : 'سنين'}`,
    negotiable ? (english ? 'Negotiable' : 'قابل للتفاوض') : (english ? 'Firm' : 'نهائي'),
  ].filter(Boolean).join(' · ');
};

const preview = (item: Entry, listing: Listing | undefined, media: Creative) => {
  const { slot, id, generation } = item;
  const { reel, photos } = media;
  const photo = photos.find(({ id }) => id === slot.photoId);
  const asset = slot.format === 'REEL' ? reel : photo;
  if (!listing || listing.status !== 'AVAILABLE' || !reel || !asset || !process.env.APPLICATION_ID) return null;
  const version = createHash('sha256').update(JSON.stringify([
    process.env.APPLICATION_ID, reel.campaignId, listing.id, listing.propertyId, listing.status, listing.updatedAt,
    listing.dealType, listing.askingPrice?.amountMicros, listing.askingPrice?.currencyCode, listing.negotiable,
    listing.downPaymentPercent, listing.installmentYears, id, generation, slot.channel, slot.account, slot.format,
    slot.copy, slot.cairo, instant(slot.cairo), slot.photoId, photo?.fileId, asset.sha256,
    reel.revision, reel.cutId, reel.exportId, reel.sha256,
  ])).digest('hex');
  return { version, url: asset.url };
};

const sign = (version: string, reservation: string | null) => {
  const key = process.env.MEDIA_APPROVAL_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) return null;
  return createHmac('sha256', Buffer.from(key, 'hex')).update(JSON.stringify(['release', version, reservation])).digest('hex');
};

const retire = (plan: Plan, item: Entry) => {
  if (!item.approval || item.approval === 'STALE') return;
  const { reservation } = item.approval;
  const { account, channel, cairo } = item.slot;
  if (reservation) plan.cancellations.push({ id: reservation, entryId: item.id, account, channel, cairo });
  item.approval = 'STALE';
};

const testReservation = (slot: Slot) =>
  process.env.RELEASE_TEST_SINK === 'pending' && slot.channel === 'FACEBOOK_PAGE' && slot.account === 'test-page-267'
    ? randomUUID() : null;

const describe = (item: Entry, plan: Plan, listing: Listing | undefined, media: Creative): Release => {
  const { approval, slot, id } = item;
  const current = preview(item, listing, media);
  const blocked = plan.cancellations.some((pending) => pending.entryId === id);
  const status = (): Release['status'] => {
    if (listing?.status !== 'AVAILABLE') return 'STOPPED';
    if (!approval) return 'REVIEW';
    if (approval === 'STALE') return 'STALE';
    if (approval.reservation) return 'SCHEDULED';
    return channels[slot.channel] === 'manual' ? 'MANUAL' : 'DISCONNECTED';
  };
  return { ...slot, id, status: status(), version: blocked ? '' : current?.version ?? '', url: current?.url ?? null };
};

const apply = (request: Change, plan: Plan, listing: Listing | undefined, media: Creative) => {
  const item = plan.entries.find((row) => row.id === request.id);
  if (request.action === 'cancel') {
    if (!item) return 'conflict';
    retire(plan, item);
    plan.entries = plan.entries.filter((row) => row !== item);
    return;
  }
  if (listing?.status !== 'AVAILABLE') return 'unavailable';
  if (request.action === 'save') {
    const slot = cleanSlot(request.slot);
    if (!slot) return 'invalid';
    if (slot.photoId && !media.photos.some((photo) => photo.id === slot.photoId)) return 'unavailable';
    if (request.id === undefined) {
      plan.entries.push({ id: randomUUID(), slot, generation: 1, approval: null });
      return;
    }
    if (!item) return 'conflict';
    retire(plan, item);
    item.slot = slot;
    item.generation++;
    return;
  }
  if (request.action !== 'approve' || !item) return 'invalid';
  const { version, status } = describe(item, plan, listing, media);
  if (!version || version !== request.version || !['REVIEW', 'STALE'].includes(status)) return 'conflict';
  if ((instant(item.slot.cairo)?.getTime() ?? 0) <= Date.now()) return 'invalid';
  const reservation = testReservation(item.slot);
  const seal = sign(version, reservation);
  if (!seal) return 'setup';
  item.approval = { seal, reservation };
};

const creative = async (api: Api, card: Card): Promise<ApprovedMedia | null> => {
  const verified = await approvedExport(api, card.id, true);
  if (!verified || verified.reel.revision !== card.mediaRevision || verified.reel.listingId !== card.listingId) return null;
  return verified;
};

const readListing = async (api: Api, card: Card) => {
  if (!card.listingId) return undefined;
  const [listing] = await api.readWhereIn<Listing>('listings',
    'id propertyId status updatedAt dealType askingPrice { amountMicros currencyCode } downPaymentPercent installmentYears negotiable',
    'id', [card.listingId]);
  return listing;
};

const conflict = { ok: false, reason: 'conflict' } as const;
const invalid = { ok: false, reason: 'invalid' } as const;

export const releases = async (api: Api, viewer: ViewerAccess, request?: ReleaseRequest | null): Promise<ReleaseReply> => {
  if (!canPlan(viewer)) return { ok: false, reason: 'forbidden' };
  if (!request) return invalid;
  if (request.action === 'list') {
    if (request.campaignId !== undefined && !isUuid(request.campaignId)) return invalid;
  } else {
    if (!isUuid(request.campaignId) || !Number.isSafeInteger(request.revision)) return invalid;
    if ((request.action !== 'save' || request.id !== undefined) && !isUuid(request.id)) return invalid;
  }
  const pendingOnly = request.action === 'list' && request.pendingOnly;
  try {
    const fields = 'id name listingId updatedAt mediaRevision releasePlan releaseRevision';
    const cards = request.campaignId ? await api.readWhereIn<Card>('marketingCampaigns', fields, 'id', [request.campaignId])
      : await api.readAll<Card>('marketingCampaigns', fields);
    if (request.campaignId && !cards.length) return { ok: false, reason: 'unavailable' };
    const calendars: ReleaseCalendar[] = [];
    for (const card of cards) {
      const plan = card.releasePlan ?? { entries: [], cancellations: [] };
      if (!request.campaignId && !plan.entries.length && !plan.cancellations.length) continue;
      const active = plan.entries.filter(({ approval }) => approval && approval !== 'STALE' && approval.reservation);
      if (pendingOnly && !active.length && !plan.cancellations.length) continue;
      const before = JSON.stringify(plan);
      let listing = await readListing(api, card);
      let verified: ApprovedMedia | null | undefined;
      if (listing?.status === 'AVAILABLE' && request.action !== 'cancel' && (!pendingOnly || active.length > 0)) {
        verified = request.action === 'list' ? await creative(api, card).catch(() => undefined) : await creative(api, card);
        listing = await readListing(api, card);
      }
      const unverified = listing?.status === 'AVAILABLE' && verified === undefined;
      const media: Creative = listing?.status === 'AVAILABLE' && verified ? verified : { reel: null, photos: [] };
      plan.cancellations = plan.cancellations.filter(({ id }) => process.env.RELEASE_TEST_SINK !== 'confirmed:' + id);
      const toCheck = pendingOnly ? active : plan.entries;
      for (const item of unverified ? [] : toCheck) {
        const { approval } = item;
        if (!approval || approval === 'STALE') continue;
        const seen = preview(item, listing, media);
        if (!seen || !approval.seal || sign(seen.version, approval.reservation) !== approval.seal) {
          retire(plan, item);
          item.generation++;
        }
      }
      const reason = request.action === 'list' ? undefined :
        request.revision !== card.releaseRevision ? 'conflict' : apply(request, plan, listing, media);

      let revision = card.releaseRevision;
      if (JSON.stringify(plan) !== before) {
        const value = { releasePlan: plan, releaseRevision: ++revision };
        const linked = card.listingId ? `listingId: { eq: "${card.listingId}" }` : 'listingId: { is: NULL }';
        const guard = `${linked} releaseRevision: { eq: ${card.releaseRevision} } mediaRevision: { eq: ${card.mediaRevision} } ${guardOn(card.updatedAt)}`;
        if (!await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id: card.id, value }], (data) => data, guard)) return conflict;
      }

      if (reason) return { ok: false, reason };
      if (pendingOnly && !plan.cancellations.length) continue;
      calendars.push({
        campaignId: card.id, name: card.name || '', revision, available: listing?.status === 'AVAILABLE',
        terms: listing ? terms(listing, !!viewer.locale?.startsWith('en')) : '',
        reel: pendingOnly ? null : media.reel?.url ?? null,
        photos: pendingOnly ? [] : media.photos.map(({ id, name, url }) => ({ id, name, url })),
        entries: pendingOnly ? [] : plan.entries.map((item): Release => unverified
          ? { ...item.slot, id: item.id, status: 'UNVERIFIED', url: null, version: '' }
          : describe(item, plan, listing, media)),
        cancellations: plan.cancellations.map(({ id, channel, account, cairo }) => ({ id, channel, account, cairo })),
      });
    }
    return { ok: true, calendars };
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
