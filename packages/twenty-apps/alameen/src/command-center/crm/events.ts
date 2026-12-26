// The CRM's events from what Twenty hands a database-event trigger, and from what the jobs wrote. Pure: the
// trigger functions and the jobs only pass these rows to emit().
import { type Side, toPrice } from 'src/command-center/crm/labels';
import { type OpsEventRow } from 'src/command-center/emit';
import { crmEvent } from 'src/command-center/registry';
import { type Money } from 'src/jobs/api';
import { type NewMatch } from 'src/jobs/match';

// The part of a DatabaseEventPayload the mappers read.
export type RecordEvent<T> = { recordId: string; workspaceMemberId?: string; properties: { before?: T; after?: T } };

type Stamped = { createdAt: string; updatedAt: string };
export type PersonRecord = Stamped & {
  name: { firstName: string | null; lastName: string | null } | null;
  buyerStage: string | null;
  sellerStage: string | null;
  sellFirstLeadId: string | null;
  moneyReadiness: string | null;
};
export type ListingRecord = Stamped & { name: string | null; askingPrice: Money; propertyId: string | null; ownerId: string | null };
export type WishRecord = Stamped & { name: string | null; buyerId: string | null };

const personName = (p: Pick<PersonRecord, 'name'>) => `${p.name?.firstName ?? ''} ${p.name?.lastName ?? ''}`.trim();
const actor = (e: RecordEvent<unknown>) => e.workspaceMemberId ?? null;

export const personCreated = (e: RecordEvent<PersonRecord>): OpsEventRow[] => {
  const after = e.properties.after;
  if (!after) return [];
  return [
    crmEvent('person.created', {
      subjectId: e.recordId,
      occurredAt: new Date(after.createdAt),
      payload: { v: 1, name: personName(after) },
      refs: { personId: e.recordId },
      actorId: actor(e),
    }),
  ];
};

// One event per side whose stage moved; both sides moved in one save are two events.
export const leadStageChanged = (e: RecordEvent<PersonRecord>): OpsEventRow[] => {
  const { before, after } = e.properties;
  if (!before || !after) return [];
  return (['buyer', 'seller'] as const satisfies readonly Side[]).flatMap((side) => {
    const field = side === 'buyer' ? 'buyerStage' : 'sellerStage';
    if (before[field] === after[field]) return [];
    return [
      crmEvent('lead.stage_changed', {
        subjectId: e.recordId,
        occurredAt: new Date(after.updatedAt),
        payload: { v: 1, name: personName(after), side, from: before[field], to: after[field] },
        refs: { personId: e.recordId },
        actorId: actor(e),
        dedupeKey: `${side}.${new Date(after.updatedAt).toISOString()}`,
      }),
    ];
  });
};

export const saleChanged = (e: RecordEvent<PersonRecord>, sellers: { id: string; name: PersonRecord['name'] }[]): OpsEventRow[] => {
  const { before, after } = e.properties;
  if (!before || !after || (!before.sellFirstLeadId && !after.sellFirstLeadId)) return [];
  if (before.sellFirstLeadId === after.sellFirstLeadId && before.moneyReadiness === after.moneyReadiness) return [];
  const state = (p: PersonRecord) => ({
    sellerId: p.sellFirstLeadId,
    sellerName: personName(sellers.find((seller) => seller.id === p.sellFirstLeadId) ?? { name: null }),
    readiness: p.moneyReadiness,
  });
  return [crmEvent('lead.sale_changed', {
    subjectId: e.recordId,
    occurredAt: new Date(after.updatedAt),
    payload: { v: 1, name: personName(after), from: state(before), to: state(after) },
    refs: { personId: e.recordId },
    actorId: actor(e),
    dedupeKey: [new Date(after.updatedAt).toISOString(), before.sellFirstLeadId, after.sellFirstLeadId, before.moneyReadiness, after.moneyReadiness].join('.'),
  })];
};

const listingRefs = (id: string, l: ListingRecord) => ({ listingId: id, propertyId: l.propertyId, personId: l.ownerId });

export const listingCreated = (e: RecordEvent<ListingRecord>): OpsEventRow[] => {
  const after = e.properties.after;
  if (!after) return [];
  return [
    crmEvent('listing.created', {
      subjectId: e.recordId,
      occurredAt: new Date(after.createdAt),
      payload: { v: 1, name: after.name ?? '', askingPrice: toPrice(after.askingPrice) },
      refs: listingRefs(e.recordId, after),
      actorId: actor(e),
    }),
  ];
};

export const listingPriceChanged = (e: RecordEvent<ListingRecord>): OpsEventRow[] => {
  const { before, after } = e.properties;
  if (!before || !after) return [];
  const [from, to] = [toPrice(before.askingPrice), toPrice(after.askingPrice)];
  if (from.amount === to.amount && from.currency === to.currency) return [];
  return [
    crmEvent('listing.price_changed', {
      subjectId: e.recordId,
      occurredAt: new Date(after.updatedAt),
      payload: { v: 1, name: after.name ?? '', from, to },
      refs: listingRefs(e.recordId, after),
      actorId: actor(e),
    }),
  ];
};

export const wishCreated = (e: RecordEvent<WishRecord>): OpsEventRow[] => {
  const after = e.properties.after;
  if (!after) return [];
  return [
    crmEvent('wish.created', {
      subjectId: e.recordId,
      occurredAt: new Date(after.createdAt),
      payload: { v: 1, name: after.name ?? '' },
      refs: { personId: after.buyerId },
      actorId: actor(e),
    }),
  ];
};

// A Match is made once ever, so its event is keyed on the Match alone: a rerun that meets it again writes nothing.
export const matchesCreated = (rows: readonly NewMatch[], now: Date): OpsEventRow[] =>
  rows.map((m) =>
    crmEvent('match.created', {
      subjectId: m.id,
      occurredAt: now,
      payload: { v: 1, name: m.name, fit: m.fit },
      refs: { personId: m.buyerId, listingId: m.listingId },
      dedupeKey: 'created',
    }),
  );

// A listing the freshness job moved. Keyed on the confirmation it follows, so a rerun the same period writes
// nothing and a listing confirmed and gone stale again gets a new event.
export const listingsAged = (
  step: 'unconfirmed' | 'withdrawn',
  listings: readonly { id: string; name: string | null; lastConfirmedAt: string; ownerId: string | null }[],
  now: Date,
): OpsEventRow[] =>
  listings.map((l) =>
    crmEvent(`listing.${step}`, {
      subjectId: l.id,
      occurredAt: now,
      payload: { v: 1, name: l.name ?? '' },
      refs: { listingId: l.id, personId: l.ownerId },
      dedupeKey: new Date(l.lastConfirmedAt).toISOString(),
    }),
  );

export type ViewingRecord = Stamped & { buyerId: string | null; status: string; startsAt: string | null };

export const viewingStatus = (event: RecordEvent<ViewingRecord>): OpsEventRow[] => {
  const { before, after } = event.properties;
  const subjectId = after?.buyerId ?? before?.buyerId;
  if (!subjectId || !after?.status) return [];
  if (before?.status === after.status && before.startsAt === after.startsAt && before.buyerId === after.buyerId) return [];
  const occurredAt = new Date(before ? after.updatedAt : after.createdAt);
  return [crmEvent(before ? 'viewing.status' : 'viewing.created', {
    subjectId,
    refs: { personId: subjectId },
    actorId: actor(event),
    occurredAt,
    dedupeKey: [event.recordId, occurredAt.toISOString(), after.status, after.startsAt, after.buyerId].join('.'),
    payload: {
      v: 1, name: 'معاينة', viewingId: event.recordId, buyerId: after.buyerId ?? null,
      ...(before ? { previousStatus: before.status, previousStartsAt: before.startsAt } : {}),
      ...(before && before.buyerId !== after.buyerId ? { previousBuyerId: before.buyerId } : {}),
      status: after.status, statusChanged: before?.status !== after.status, startsAt: after.startsAt ?? null,
    },
  })];
};
