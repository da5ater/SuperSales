import { randomUUID } from 'node:crypto';

import { type ConfirmedFacts, type FamilyRequest, type FamilyResult } from 'src/family-intake/contract';
import { type Api, inbox, logKey, type Mark, type Review } from 'src/family-intake/inbox';
import { DECISION_MARK, LISTING, MEDIA, OPS_EVENT, PROPERTY, uid } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';
import { sameUpdate, textRevision } from 'src/vivia/update-guards';

const changed = { ok: false, reason: 'changed' } as const;
const invalid = { ok: false, reason: 'invalid' } as const;
const denied = { ok: false, reason: 'access' } as const;

const permissions: [string, string[], string[]][] = [
  [OPS_EVENT.object, [OPS_EVENT.field.payload, OPS_EVENT.field.subjectId, OPS_EVENT.field.subjectObject,
    OPS_EVENT.field.occurredAt, OPS_EVENT.field.module, OPS_EVENT.field.version, OPS_EVENT.field.eventType], []],
  [DECISION_MARK.object, [DECISION_MARK.field.name, DECISION_MARK.field.version], [DECISION_MARK.field.name, DECISION_MARK.field.version]],
  [LISTING.object, [LISTING.field.name, LISTING.field.property, LISTING.field.askingPrice], [LISTING.field.askingPrice]],
  [PROPERTY.object, [PROPERTY.field.propertyType, PROPERTY.field.floor, PROPERTY.field.sizeM2], [PROPERTY.field.floor, PROPERTY.field.sizeM2]],
  [MEDIA.object, [MEDIA.field.kind, MEDIA.field.visibility, MEDIA.field.stage, MEDIA.field.file, MEDIA.field.thumbnail, MEDIA.field.listing, MEDIA.field.property],
    [MEDIA.field.listing, MEDIA.field.property]],
];

const valid = (facts: ConfirmedFacts) =>
  Number.isInteger(facts?.floor) && facts.floor >= 0 && facts.floor <= 60 &&
  Number.isInteger(facts.sizeM2) && facts.sizeM2 >= 10 && facts.sizeM2 < 1_000_000 &&
  Number.isInteger(facts.price) && facts.price >= 1_000 && facts.price <= 10_000_000_000;

const record = async (api: Api, review: Review, name: string, value: object) => {
  const append = name === logKey(review.item.id, 'authorize');
  const old = append ? undefined : review.marks.get(name)?.[0];
  const version = JSON.stringify({ ...value, at: new Date().toISOString(), writeId: randomUUID() });
  const key = append ? JSON.stringify([name, value]) : name;
  const mark = { name, version, id: old?.id ?? uid(`decisionMark.${key}`) };
  if (old) {
    const guard = `or: [{ ${textRevision('version', old.version)} }, { ${textRevision('version', version)} }]`;
    if (await api.updateByValue('DecisionMark', 'DecisionMarks', [{ id: old.id, value: version }], (next) => ({ version: next }), guard) !== 1) return false;
  } else {
    try {
      if (await api.createMany('DecisionMark', 'DecisionMarks', [mark]) !== 1) return false;
    } catch (error) {
      if (String(error).includes('A duplicate entry was detected')) return false;
      throw error;
    }
  }
  if (!append) review.marks.set(name, [mark]);
  return true;
};

const busy = (review: Review, name: string) => {
  const prior = JSON.parse(review.marks.get(name)?.[0].version ?? 'null');
  return prior?.status === 'saving' && Date.now() - Date.parse(prior.at) < 45_000;
};

const claim = async (api: Api, review: Review, name: string, value: object) => {
  if (busy(review, name)) return false;
  return record(api, review, name, { ...value, status: 'saving' });
};

const ownsClaim = async (api: Api, review: Review, name: string) => {
  const [current] = await api.readWhereIn<Mark>('decisionMarks', 'id name version', 'name', [name]);
  return current && current.version === review.marks.get(name)?.[0].version;
};

const confirm = async (api: Api, review: Review, { listingId, facts }: Extract<FamilyRequest, { action: 'confirm' }>) => {
  const listing = review.listings.find((row) => row.id === listingId);
  if (!listing || !valid(facts) || review.item.confirmed) return invalid;
  const property = listing.property;
  const propertyId = property.id;
  if (review.media.some((row) => (row.listingId || row.propertyId) && (row.listingId !== listingId || row.propertyId !== propertyId))) return changed;
  const detached = review.media.filter((row) => !row.listingId);
  const attach = async () => {
    if (!detached.length) return true;
    const revisions = detached.map((row) => `{ id: { eq: "${row.id}" } ${sameUpdate(row.updatedAt)} }`);
    const guard = `visibility: { eq: INTERNAL } stage: { eq: RAW } propertyId: { is: NULL } listingId: { is: NULL } or: [${revisions.join(', ')}]`;
    const changes = detached.map(({ id }) => ({ id, value: { listingId, propertyId } }));
    return await api.updateByValue('Media', 'Medias', changes, (value) => value, guard) === changes.length;
  };
  if (review.item.attachmentsOnly) return await attach() ? null : changed;

  const { floor, sizeM2, price } = facts;
  const name = logKey(review.item.id, 'confirm');
  const baseline = review.item.candidates.find((candidate) => candidate.listingId === listingId)?.current;
  const receipt = { listingId, propertyId, floor, sizeM2, price, baseline };
  if (!await claim(api, review, name, receipt)) return changed;
  const link = `propertyId: { eq: "${propertyId}" }`;
  const askingPrice = egpMoney(price);
  const readListing = async () => {
    const [current] = await api.readWhereIn<typeof listing>('listings',
      'id askingPrice { currencyCode amountMicros } property { id floor sizeM2 }', 'id', [listingId]);
    return current;
  };
  const matchesPrice = (current: typeof listing) => current?.property?.id === propertyId &&
    current.askingPrice?.currencyCode === 'EGP' && Number(current.askingPrice.amountMicros) === askingPrice.amountMicros;
  const matchesProperty = (current: typeof listing) => current?.property?.id === propertyId &&
    current.property.floor === floor && current.property.sizeM2 === sizeM2;
  let priceCount: number | undefined;
  let propertyCount: number | undefined;
  let committed = false;
  try {
    priceCount = await api.updateByValue('Listing', 'Listings', [{ id: listingId, value: askingPrice }],
      (value) => ({ askingPrice: value }), `${link} ${sameUpdate(listing.updatedAt)}`);
    if (priceCount !== 1) return changed;
    propertyCount = await api.updateByValue('Property', 'Properties', [{ id: propertyId, value: { floor, sizeM2 } }],
      (value) => value, sameUpdate(property.updatedAt));
    if (propertyCount !== 1) return changed;
    const current = await readListing();
    if (!matchesPrice(current) || !matchesProperty(current)) return changed;
    if (!await attach()) return changed;
    committed = await record(api, review, name, { ...receipt, status: 'confirmed' });
    return committed ? null : changed;
  } finally {
    if (!committed && await ownsClaim(api, review, name)) {
      try {
        const current = await readListing();
        if (priceCount === 1 && propertyCount !== 0 && current?.property?.id === propertyId) {
          for (const field of ['floor', 'sizeM2'] as const) {
            if (current.property[field] !== facts[field] || property[field] === facts[field]) continue;
            await api.updateByValue('Property', 'Properties', [{ id: propertyId, value: property[field] }],
              (value) => ({ [field]: value }), `${field}: { eq: ${facts[field]} }`);
          }
        }
        if (priceCount !== 0 && matchesPrice(current)) {
          await api.updateByValue('Listing', 'Listings', [{ id: listingId, value: listing.askingPrice }],
            (value) => ({ askingPrice: value }), `${link} askingPrice: { amountMicros: { eq: ${askingPrice.amountMicros} } currencyCode: { eq: "EGP" } }`);
        }
      } finally {
        await record(api, review, name, { status: 'changed' });
      }
    }
  }
};

const apply = async (api: Api, review: Review, request: Exclude<FamilyRequest, { action: 'read' }>) => {
  const { question, conflict, confirmed, candidates, id } = review.item;
  if (request.action === 'confirm') return confirm(api, review, request);
  if (request.action === 'authorize') {
    if (!question || question.authorized) return invalid;
    const log = { transport: 'test', recipient: question.recipient, text: question.text, listingIds: candidates.map((c) => c.listingId) };
    return await record(api, review, logKey(id, 'authorize'), log) ? null : changed;
  }
  if (!conflict || !['pending', 'deferred'].includes(conflict.status)) return invalid;
  const name = logKey(id, 'conflict');
  const receipt = { messageId: review.brokerId, floor: conflict.floor };
  if (request.action !== 'accept' && busy(review, name)) return changed;
  const status = request.action === 'defer' ? 'deferred' : request.action === 'reject' ? 'rejected' : 'accepted';
  if (request.action === 'accept') {
    if (!confirmed) return invalid;
    const { property } = review.listings[0];
    if (!await claim(api, review, name, receipt)) return changed;
    const changes = [{ id: property.id, value: conflict.floor }];
    try {
      const count = await api.updateByValue('Property', 'Properties', changes, (floor) => ({ floor }), sameUpdate(property.updatedAt));
      if (count === 1) return await record(api, review, name, { ...receipt, status }) ? null : changed;
    } catch (error) {
      if (await ownsClaim(api, review, name)) {
        const [current] = await api.readWhereIn<{ floor: number | null }>('properties', 'floor', 'id', [property.id]);
        await record(api, review, name, { ...receipt, status: current?.floor === conflict.floor ? 'accepted' : 'changed' });
      }
      throw error;
    }
    await record(api, review, name, { ...receipt, status: 'changed' });
    return changed;
  }
  return await record(api, review, name, { ...receipt, status }) ? null : changed;
};

export const familyIntake = async (api: Api, viewer: ViewerAccess, request?: FamilyRequest | null, locale: 'ar' | 'en' = 'ar'): Promise<FamilyResult> => {
  if (!request || !['read', 'confirm', 'authorize', 'accept', 'reject', 'defer'].includes(request.action)) return invalid;
  for (const [object, read, write] of permissions) {
    if (!viewer.canRead(object) || !read.every((field) => viewer.canReadField(object, field))) return denied;
    if (write.length && (!viewer.canUpdate(object) || !write.every((field) => viewer.canUpdateField(object, field)))) return denied;
  }
  try {
    const reviews = await inbox(api);
    if (request.action === 'read') return { ok: true, locale, items: reviews.map(({ item }) => item) };
    const review = reviews.find(({ item }) => item.id === request.id);
    if (!review || review.item.version !== request.version) return changed;
    const failure = await apply(api, review, request);
    return failure ?? { ok: true, locale, items: (await inbox(api)).map(({ item }) => item) };
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
