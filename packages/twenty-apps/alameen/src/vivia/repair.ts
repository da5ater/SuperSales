import { randomUUID } from 'node:crypto';

import { switchesCovering } from 'src/command-center/jobs';
import { vivia } from 'src/command-center/modules/vivia.module';
import { typeFacts } from 'src/fields/type-facts';
import { LISTING, LISTING_B9, MEDIA, OPS_SWITCH, PROPERTY } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { staleBefore } from 'src/jobs/freshness';
import { changeOfferPolicy } from 'src/vivia/offer-reply-policy';
import { sameUpdate, textRevision } from 'src/vivia/update-guards';
import { readiness, readinessItems, type ReadinessListing, type ReadinessProperty } from 'src/vivia/readiness';
import { canManageMedia, type Candidate, isClip, mediaOption, repairGap } from 'src/vivia/gap-actions';
import { previewReply, repliesEnabled } from 'src/vivia/limited-replies';
import { runReadiness } from 'src/jobs/readiness-run';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';
import { offSwitch } from 'src/running/track';
import { type Checklist, type Fact, type Listing, type Property, type RepairResult, validEdit } from 'src/vivia/checklist';

type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'updateByValue' | 'gql'>;
export type RepairRequest = {
  replyScope?: unknown; updatedAt?: unknown; status?: unknown; confirmedName?: unknown; stopMarketingAndReplies?: unknown;
  listingId?: unknown; action?: unknown; propertyId?: unknown; propertyType?: unknown; field?: unknown; prior?: unknown; value?: unknown };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const facts: Fact[] = ['propertyType', 'floor', 'rooms', 'frontage', 'permittedUse', 'irrigation', 'roadAccess'];
const isFact = (key: unknown): key is Fact => facts.some((field) => key === field);

const factGuard = (property: Property, field: Fact) => {
  const type = property.propertyType == null ? 'propertyType: { is: NULL }' : `propertyType: { eq: ${property.propertyType} }`;
  if (field === 'propertyType') return type;
  if (field === 'floor' || field === 'rooms') {
    const prior = property[field];
    return `${type} ${field}: { ${prior === null ? 'is: NULL' : `eq: ${prior}`} }`;
  }
  return `${type} ${textRevision(field, property[field])}`;
};

const read = async (api: Api, listingId: string, viewer: ViewerAccess, now: Date, scope: string | null): Promise<Checklist | null> => {
  const canReadStatus = viewer.canReadField(LISTING.object, LISTING.field.status);
  const canReadReplies = viewer.canReadField(LISTING.object, LISTING_B9.limitedReplies);
  const canCalculate = viewer.canReadField(LISTING.object, LISTING.field.askingPrice) &&
    [PROPERTY.field.area, PROPERTY.field.sizeM2, PROPERTY.field.finishing, PROPERTY.field.licenceStatus].every(id => viewer.canReadField(PROPERTY.object, id)) &&
    [MEDIA.field.visibility, MEDIA.field.kind, MEDIA.field.stage, MEDIA.field.file, MEDIA.field.listing, MEDIA.field.shot, MEDIA.field.checksum].every(id => viewer.canReadField(MEDIA.object, id));
  const clips = canCalculate && canManageMedia(viewer) &&
    [LISTING_B9.viviaReady, LISTING_B9.viviaMissing, LISTING_B9.viviaProgress, LISTING_B9.viviaCheckedAt].every(id => viewer.canUpdateField(LISTING.object, id));
  const fields = (canReadStatus ? 'status ' : '') + (canCalculate ? 'askingPrice { amountMicros } ' : '') + (viewer.canReadField(LISTING.object, LISTING.field.name) ? 'name ' : '') + 'id updatedAt propertyId viviaReady viviaMissing viviaProgress viviaCheckedAt lastConfirmedAt' + (canReadReplies ? ' limitedReplies' : '');
  const [listing] = await api.readAll<Listing & ReadinessListing & { status?: string; name?: string }>('listings', fields, `{ id: { eq: "${listingId}" } }`);
  if (listing?.id !== listingId) return null;
  const [property] = listing.propertyId
    ? await api.readAll<Property & ReadinessProperty>('properties', 'id ' + facts.join(' ') + (canCalculate ? ' area { id } sizeM2 finishing licenceStatus' : ''), `{ id: { eq: "${listing.propertyId}" } }`)
    : [];
  const media = canCalculate ? await api.readAll<Candidate>('medias',
    (clips ? 'name updatedAt ' : '') + 'id listingId visibility kind stage shot checksum deletedAt file { fileId }',
    `{ listingId: { eq: "${listingId}" } }`) : [];
  const score = canCalculate ? readiness(listing, property ?? null, media, now) : null;
  const videos = clips ? media.filter(m => isClip(m, listingId) && m.file?.length) : [];
  const internal = videos.find(m => m.visibility === 'INTERNAL');
  const applicable = readinessItems(property?.propertyType, !!property);
  const editable = facts.filter((field) => property && (field === 'propertyType' || typeFacts(property.propertyType).includes(field)) &&
    viewer.canUpdateField(PROPERTY.object, PROPERTY.field[field]));
  if (property) {
    for (const field of facts) {
      if (field !== 'propertyType' && property[field] === '') property[field] = null;
    }
  }
  const confirmed = Date.parse(listing.lastConfirmedAt);
  const canManageReplies = !!scope && canReadStatus && canReadReplies && viewer.canUpdateField(LISTING.object, LISTING_B9.limitedReplies);
  return {
    status: listing.status, confirmationFresh: confirmed > +staleBefore(now) && confirmed <= +now,
    replyScope: canManageReplies ? scope : undefined,
    canChangeStatus: canManageReplies && viewer.canUpdateField(LISTING.object, LISTING.field.status),
    id: listing.id, updatedAt: listing.updatedAt, propertyId: listing.propertyId, name: listing.name,
    viviaCheckedAt: listing.viviaCheckedAt, lastConfirmedAt: listing.lastConfirmedAt,
    viviaReady: score?.ready ?? listing.viviaReady, viviaProgress: score?.progress ?? listing.viviaProgress,
    viviaMissing: score?.missing ?? (listing.viviaMissing ?? []).filter((item) => applicable.includes(item)),
    ...(clips && {
      publicClips: videos.filter(m => m.visibility === 'PUBLIC' && m.checksum?.trim()).map(mediaOption),
      internalClip: internal ? internal.name?.trim() ?? '' : null,
    }),
    english: viewer.locale?.startsWith('en'), property: property ? {
      id: property.id, propertyType: property.propertyType, floor: property.floor, rooms: property.rooms,
      frontage: property.frontage, permittedUse: property.permittedUse, irrigation: property.irrigation, roadAccess: property.roadAccess,
    } : null, editable,
    limitedReplies: canReadReplies && listing.limitedReplies ? listing.limitedReplies : null,
    repliesEnabled: canReadReplies && repliesEnabled(listing),
    canManageReplies,
  };
};

export const repairListing = async (api: Api, viewer: ViewerAccess, request: RepairRequest, now: Date, scope: string | null = null): Promise<RepairResult> => {
  const { listingId, action, field, value, prior } = request;
  const gap = action === 'options' || action === 'saveGap' || action === 'prepareMedia' || action === 'revokeMedia';
  const withdraw = action === 'withdrawOffer';
  const recover = action === 'recoverOffer';
  const permission = withdraw || recover || action === 'enableReplies' || action === 'revokeReplies';
  if (typeof listingId !== 'string' || !uuid.test(listingId) || (!gap && !permission && action !== 'preview' && action !== 'read' && action !== 'check' && action !== 'save')) {
    return { ok: false, reason: 'invalid' };
  }
  if (!mayRead(viewer, [LISTING.object, PROPERTY.object, MEDIA.object, OPS_SWITCH.object]) ||
      !viewer.canReadField(LISTING.object, LISTING.field.property) ||
      !facts.every((key) => viewer.canReadField(PROPERTY.object, PROPERTY.field[key]))) return { ok: false, reason: 'access' };

  const before = await read(api, listingId, viewer, now, scope);
  if (!before) return { ok: false, reason: 'changed' };
  if (action === 'read') return { ok: true, checklist: before, saved: false, checked: false };
  if (action === 'preview') {
    if (!before.canManageReplies || !viewer.canReadField(PROPERTY.object, PROPERTY.field.sizeM2)) return { ok: false, reason: 'access' };
    const preview = await previewReply(api, listingId, { viewer, revision: before.limitedReplies });
    return { ok: true, checklist: before, saved: false, checked: false, preview };
  }
  if (permission) {
    if (!scope || !before.canManageReplies || ((withdraw || recover) && !before.canChangeStatus)) return { ok: false, reason: 'access' };
    const enable = action === 'enableReplies';
    const expected = prior === '' ? null : prior;
    const { propertyId, updatedAt, status, limitedReplies } = before;
    // Removing permission needs the exact current link snapshot, even if the office has detached the property.
    if (!status || (request.propertyId !== null && typeof request.propertyId !== 'string') || request.propertyId !== propertyId ||
        (action !== 'revokeReplies' && (!propertyId || before.property?.id !== propertyId)) ||
        !Number.isFinite(Date.parse(updatedAt)) ||
        request.status !== status || request.updatedAt !== updatedAt || expected !== limitedReplies ||
        typeof request.replyScope !== 'string') return { ok: false, reason: 'changed' };
    if (withdraw && (typeof request.confirmedName !== 'string' || request.stopMarketingAndReplies !== true)) {
      return { ok: false, reason: 'invalid' };
    }
    const decision = changeOfferPolicy(
      { workspaceId: request.replyScope, listingId, propertyId: request.propertyId, revision: request.updatedAt },
      {
        workspaceId: scope, listingId: before.id, propertyId, revision: updatedAt, name: before.name ?? '',
        choice: status === 'WITHDRAWN' ? 'withdrawn' : before.repliesEnabled ? 'confirmed' : 'paused',
        canManage: before.canManageReplies, available: status === 'AVAILABLE',
      },
      withdraw ? { type: 'withdraw', confirmedName: String(request.confirmedName), stopMarketingAndReplies: true }
        : { type: enable ? 'allow' : recover ? 'recover' : 'pause' },
    );
    if (decision.result !== 'change' || (enable && (before.repliesEnabled || !before.confirmationFresh)) ||
        (action === 'revokeReplies' && !limitedReplies?.startsWith('on:'))) return { ok: false, reason: 'changed' };
    if (enable && await offSwitch(api, switchesCovering(vivia, 'listingReadiness'))) return { ok: false, reason: 'paused' };

    // Change status and rotate the grant together. Recovery leaves publishing and replies off.
    const value = decision.choice === 'confirmed' ? `on:${listingId}:${propertyId}:${randomUUID()}` : `off:${randomUUID()}`;
    const nextStatus = withdraw ? 'WITHDRAWN' : recover ? 'UNCONFIRMED' : status;
    const guard = `${sameUpdate(updatedAt)} ${textRevision('limitedReplies', limitedReplies)}` +
      (propertyId === null ? ' propertyId: { is: NULL }' : ` propertyId: { eq: "${propertyId}" }`) +
      ` status: { eq: ${status} }` +
      (withdraw ? ` name: { eq: ${JSON.stringify(before.name)} }` : '');
    try {
      const count = await api.updateByValue('Listing', 'Listings', [{ id: listingId, value }],
        (limitedReplies) => ({ limitedReplies, ...((withdraw || recover) && { status: nextStatus }) }), guard);
      if (count !== 1) return { ok: false, reason: 'changed' };
      const checklist = await read(api, listingId, viewer, now, scope);
      if (checklist?.limitedReplies !== value || checklist.repliesEnabled !== enable ||
          checklist.status !== nextStatus || checklist.propertyId !== propertyId) return { ok: false, reason: 'changed' };
      return { ok: true, checklist, saved: false, checked: false };
    } catch {
      return { ok: false, reason: 'permissionUnchecked' };
    }
  }
  if (![LISTING_B9.viviaReady, LISTING_B9.viviaMissing, LISTING_B9.viviaProgress, LISTING_B9.viviaCheckedAt].every((id) => viewer.canUpdateField(LISTING.object, id))) {
    return { ok: false, reason: 'access' };
  }
  if (await offSwitch(api, switchesCovering(vivia, 'listingReadiness'))) return { ok: false, reason: 'paused' };

  if (gap) {
    const result = await repairGap(api, viewer, before, request, now);
    if (result !== 'saved') return result;
  }
  if (action === 'save') {
    if (!isFact(field) || !validEdit(field, value)) {
      return { ok: false, reason: 'invalid' };
    }
    const property = before.property;
    if (!property || property.id !== request.propertyId || prior !== property[field] || property.propertyType !== request.propertyType) {
      return { ok: false, reason: 'changed' };
    }
    if (!before.editable.includes(field)) return { ok: false, reason: 'access' };
    const guard = factGuard(property, field);
    // Twenty omits one-to-many relations from PropertyFilterInput. Re-read the link as the last
    // operation before the guarded update, then report a concurrent relink separately from a rejected save.
    const [link] = await api.readAll<{ propertyId: string | null }>('listings', 'id propertyId', `{ id: { eq: "${listingId}" } }`);
    if (link?.propertyId !== property.id) return { ok: false, reason: 'changed' };
    const count = await api.updateByValue('Property', 'Properties', [{ id: property.id, value }], (next) => ({ [field]: next }), guard);
    if (count !== 1) return { ok: false, reason: 'changed' };
  }

  try {
    const result = await runReadiness(api, [listingId], now, true);
    const checklist = await read(api, listingId, viewer, now, scope);
    if ((action === 'save' || (gap && field !== 'PROPERTY')) && checklist?.propertyId !== request.propertyId) return { ok: false, reason: 'savedRelinked' };
    if (!checklist) return { ok: false, reason: 'changed' };
    if (action === 'save' && isFact(field) && checklist.property?.[field] !== value) {
      return { ok: false, reason: 'savedUnchecked' };
    }
    return { ok: true, checklist, saved: action === 'save' || gap, checked: result.passes < 3 };
  } catch (error) {
    if (action === 'save' || gap) return { ok: false, reason: 'savedUnchecked' };
    throw error;
  }
};
