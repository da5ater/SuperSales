import { createHash, randomUUID } from 'node:crypto';

import { validate as isUuid } from 'uuid';

import { LISTING, MARKETING_CAMPAIGN } from 'src/ids';
import { type createApi, guardOn, type Money } from 'src/jobs/api';
import { approvedExport, type ApprovedMedia, mayEditMedia } from 'src/marketing/media-revisions';
import { channels, type Release, type ReleaseCalendar, type ReleaseReply, type ReleaseRequest, type Slot } from 'src/marketing/release-contract';
import { type Acceptance, approveDelivery, cancelDelivery, deliver, type Entry, frozen, reservationSeal, trusted } from 'src/marketing/release-delivery';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Cancellation = ReleaseCalendar['cancellations'][number] & { entryId: string };
type Plan = { entries: Entry[]; cancellations: Cancellation[]; acceptances?: Acceptance[] };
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
export const canPlan = (viewer: ViewerAccess) =>
  mayEditMedia(viewer) && mayRead(viewer, [object, LISTING.object], [
    ...[...planFields, 'f7431109-6bd6-59ad-8bfe-e941042331cc', '743a8e26-e41d-5632-9b5a-1bad4bcb052e'].map((field) => ({ object, field })),
    ...listingFields.map((field) => ({ object: LISTING.object, field })),
  ]) && planFields.every((id) => viewer.canUpdateField(object, id));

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
  if (!channels.includes(channel) ||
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
  const source = {
    version, channel: slot.channel, account: slot.account, campaignId: reel.campaignId, listingId: listing.id,
    mediaRevision: reel.revision, cutId: reel.cutId, exportId: slot.photoId ?? reel.exportId, sha256: asset.sha256,
  };
  return { source, url: asset.url };
};

const retire = (plan: Plan, item: Entry) => {
  if (!item.approval || item.approval === 'STALE') return;
  const reservation = 'reservation' in item.approval && item.approval.reservation;
  const { account, channel, cairo } = item.slot;
  if (reservation) plan.cancellations.push({ id: reservation, entryId: item.id, account, channel, cairo });
  item.approval = 'STALE';
};

const describe = (item: Entry, plan: Plan, listing: Listing | undefined, media: Creative, unverified: boolean, corrupt: boolean): Release => {
  const { approval, slot, id } = item;
  const { channel, account, format, photoId, copy, cairo } = slot;
  const base = { id, channel, account, format, photoId, copy, cairo, version: '', url: null };
  if (corrupt) return { ...base, status: 'STALE' };
  const current = preview(item, listing, media);
  if (approval && approval !== 'STALE' && 'source' in approval) {
    const { source, outcome } = approval;
    if (unverified && !frozen(approval)) return { ...base, status: 'UNVERIFIED', lastStatus: outcome.status };
    const url = current?.source.version === source.version && outcome.status !== 'CANCELLED' ? current.url : null;
    return {
      ...base, status: outcome.status, version: source.version, url,
      ...(source.publisher === 'postiz-test' && { simulated: true }),
      ...(outcome.status === 'CONFIRMED' && { receipt: { ...source, ...outcome.receipt } }),
    };
  }
  if (unverified) return { ...base, status: 'UNVERIFIED' };
  const blocked = plan.cancellations.some((pending) => pending.entryId === id);
  const status = listing?.status !== 'AVAILABLE' ? 'STOPPED' : !approval ? 'REVIEW' : approval === 'STALE' ? 'STALE' : 'SCHEDULED';
  return { ...base, status, version: blocked ? '' : current?.source.version ?? '', url: current?.url ?? null };
};

const apply = (request: Change, plan: Plan, listing: Listing | undefined, media: Creative, corrupt: Set<Entry>) => {
  const item = plan.entries.find((row) => row.id === request.id);
  if (item && corrupt.has(item)) return 'conflict';
  const approval = item?.approval;
  const delivery = approval && approval !== 'STALE' && 'source' in approval ? approval : null;
  if (request.action === 'reconcile' && item && delivery) return deliver(request, item, delivery, plan);
  if (delivery && frozen(delivery)) return 'conflict';
  if (request.action === 'cancel') {
    if (!item) return 'conflict';
    if (delivery) return cancelDelivery(item, delivery);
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
  if (!item) return 'invalid';
  const seen = preview(item, listing, media);
  if (!seen || request.version !== seen.source.version || plan.cancellations.some((row) => row.entryId === item.id)) return 'conflict';
  if (request.action !== 'approve') return delivery ? deliver(request, item, delivery, plan) : 'conflict';
  if (approval && approval !== 'STALE') return 'conflict';
  const due = instant(item.slot.cairo);
  if (!due || due.getTime() <= Date.now()) return 'invalid';
  return approveDelivery(item, seen.source, due);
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
  // A list can retire approvals, including on cards omitted from pending results.
  let changed = false;
  try {
    const fields = 'id name listingId updatedAt mediaRevision releasePlan releaseRevision';
    const cards = request.campaignId ? await api.readWhereIn<Card>('marketingCampaigns', fields, 'id', [request.campaignId])
      : await api.readAll<Card>('marketingCampaigns', fields);
    if (request.campaignId && !cards.length) return { ok: false, reason: 'unavailable' };
    const calendars: ReleaseCalendar[] = [];
    for (const card of cards) {
      const plan = card.releasePlan ?? { entries: [], cancellations: [] };
      if (!request.campaignId && !plan.entries.length && !plan.cancellations.length) continue;
      const toCheck = pendingOnly ? plan.entries.filter(({ approval }) => approval && approval !== 'STALE' &&
        (!('source' in approval) || !frozen(approval) || approval.outcome.status === 'UNCERTAIN')) : plan.entries;
      if (pendingOnly && !toCheck.length && !plan.cancellations.length) continue;
      const before = JSON.stringify(plan);
      let listing = await readListing(api, card);
      let verified: ApprovedMedia | null | undefined;
      if (listing?.status === 'AVAILABLE' && request.action !== 'cancel' && (!pendingOnly || toCheck.length > 0)) {
        verified = request.action === 'list' || request.action === 'reconcile'
          ? await creative(api, card).catch(() => undefined) : await creative(api, card);
        listing = await readListing(api, card);
      }
      const unverified = listing?.status === 'AVAILABLE' && verified === undefined;
      const media: Creative = listing?.status === 'AVAILABLE' && verified ? verified : { reel: null, photos: [] };
      plan.cancellations = plan.cancellations.filter(({ id }) => process.env.RELEASE_TEST_SINK !== 'confirmed:' + id);
      const corrupt = new Set<Entry>();
      for (const item of toCheck) {
        const { approval } = item;
        if (!approval || approval === 'STALE') continue;
        if ('source' in approval) {
          if (!trusted(item, approval, card.id)) corrupt.add(item);
          if (corrupt.has(item) || frozen(approval)) continue;
        }
        if (unverified) continue;
        const seen = preview(item, listing, media);
        if (seen) {
          if ('source' in approval) {
            if (seen.source.version === approval.source.version) continue;
          } else if (approval.seal && reservationSeal(seen.source.version, approval.reservation) === approval.seal) {
            if (!approval.reservation) approveDelivery(item, seen.source, null);
            continue;
          }
        }
        retire(plan, item);
        item.generation++;
      }
      const reason = request.action === 'list' ? undefined :
        request.revision !== card.releaseRevision ? 'conflict' : apply(request, plan, listing, media, corrupt);

      let revision = card.releaseRevision;
      if (JSON.stringify(plan) !== before) {
        const value = { releasePlan: plan, releaseRevision: ++revision };
        const linked = card.listingId ? `listingId: { eq: "${card.listingId}" }` : 'listingId: { is: NULL }';
        const guard = `${linked} releaseRevision: { eq: ${card.releaseRevision} } mediaRevision: { eq: ${card.mediaRevision} } ${guardOn(card.updatedAt)}`;
        if (!await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id: card.id, value }], (data) => data, guard)) return { ...conflict, changed };
        changed = true;
      }

      if (reason) return { ok: false, reason, changed };
      const entries = (pendingOnly ? toCheck : plan.entries).map((item) => describe(item, plan, listing, media, unverified, corrupt.has(item)))
        .filter(({ status, lastStatus }) => !pendingOnly || ['UNCERTAIN', 'FAILED', 'MANUAL', 'DISCONNECTED'].includes(lastStatus ?? status));
      if (pendingOnly && !entries.length && !plan.cancellations.length) continue;
      calendars.push({
        campaignId: card.id, name: card.name || '', revision, available: listing?.status === 'AVAILABLE',
        terms: listing ? terms(listing, !!viewer.locale?.startsWith('en')) : '',
        reel: pendingOnly ? null : media.reel?.url ?? null,
        photos: pendingOnly ? [] : media.photos.map(({ id, name, url }) => ({ id, name, url })),
        entries,
        cancellations: plan.cancellations.map(({ id, channel, account, cairo }) => ({ id, channel, account, cairo })),
      });
    }
    return { ok: true, calendars, changed };
  } catch {
    return { ok: false, reason: 'failed', changed };
  }
};
