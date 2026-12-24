// The CRM's decisions (#85 slice 2): open owner calls, new matches and due follow-ups, each read from the
// records themselves, so there is no second copy to drift. Approving one is a write guarded on the state it was
// read in, so two people approving at once, or an approve after an edit, change nothing the second time.

import { type Api, type DecisionItem, type DecisionSpec, type Price } from 'src/command-center/contract';
import { about, stage, toPrice } from 'src/command-center/crm/labels';
import { readViewingsWithoutFee } from 'src/command-center/crm/fee-decisions';
import { approveLeadReminder, logContact, readBookings, readLeadReminders } from 'src/command-center/crm/lead-decisions';
import { readContacts, responseEvidence, type ResponsePerson } from 'src/command-center/crm/response';
import { readViewingsToBook } from 'src/command-center/crm/viewing-decisions';
import { isolate } from 'src/command-center/emit';
import { CALL, LISTING, LISTING_QUESTION, MATCH, PERSON, PERSON_B6C, PROPOSAL, SIGHTING, VIEWING, WISH } from 'src/ids';
import { amount, isPermissionDenied, type Money } from 'src/jobs/api';
import { FRESHNESS_TASK_KIND, FRESHNESS_TASKS, type FreshnessTaskKind } from 'src/jobs/freshness';
import { FOREIGN, sightingTotal } from 'src/jobs/match';
import { logProposal } from 'src/jobs/proposals';
import { type PriceUnit } from 'src/jobs/market';
import { STANDARD } from 'src/make-it-ours/state';
import { dayLabel, visitKey, type VisitPhoto } from 'src/trust/badge';

const PERSON_OBJECT = STANDARD.person.object;
const responseFields = [
  ...[PERSON_B6C.firstMessageAt, PERSON_B6C.bookedAt, PERSON.followUpAt].map((field) => ({ object: PERSON_OBJECT, field })),
  ...[CALL.field.person, CALL.field.calledAt, CALL.field.outcome].map((field) => ({ object: CALL.object, field })),
  ...[LISTING_QUESTION.field.askedAt, LISTING_QUESTION.field.askedBy].map((field) => ({ object: LISTING_QUESTION.object, field })),
];
const TASK_OBJECT = STANDARD.task.object;
const ASKING_PRICE = { object: LISTING.object, field: LISTING.field.askingPrice };

const UNKNOWN: Price = { amount: null, currency: null };
const MONEY = '{ amountMicros currencyCode }';
const NAME = 'name { firstName lastName }';
const PHONE = 'phones { primaryPhoneNumber primaryPhoneCallingCode }';

type FullName = { firstName: string | null; lastName: string | null } | null;
type Phones = { primaryPhoneNumber: string | null; primaryPhoneCallingCode: string | null } | null;

const fullName = (name: FullName) => `${name?.firstName ?? ''} ${name?.lastName ?? ''}`.trim();
const phoneOf = (phones: Phones) => (phones?.primaryPhoneNumber ? `${phones.primaryPhoneCallingCode ?? ''}${phones.primaryPhoneNumber}` : null);

// "Today" is the worker's local day, the same as the old اليوم tables: due before the end of it.
const endOfToday = (now: Date) => {
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  return end.toISOString();
};
const onlyId = (id: string | undefined) => (id ? `, id: { eq: "${id}" }` : '');

// Owner calls ---------------------------------------------------------------------------------------------

type CallTask = { id: string; title: string | null; dueAt: string; taskTargets: { edges: { node: { targetListingId: string | null } }[] } };
type CallListing = { id: string; name: string | null; status: string; askingPrice: Money; owner: { name: FullName; phones: Phones } | null };

// The item and, for the approve, the status its listing had when read.
type Call = { item: DecisionItem; listingStatus: string | null };

const readCallRows = async (api: Api, now: Date, kind: FreshnessTaskKind, only?: string): Promise<Call[]> => {
  const tasks = await api.readAll<CallTask>(
    'tasks',
    'id title dueAt taskTargets { edges { node { targetListingId } } }',
    `{ taskKind: { eq: ${FRESHNESS_TASK_KIND[kind]} }, status: { in: [TODO, IN_PROGRESS] }, dueAt: { lt: "${endOfToday(now)}" }${onlyId(only)} }`,
  );
  const listingOf = new Map(tasks.map((task) => [task.id, task.taskTargets.edges.find((e) => e.node.targetListingId)?.node.targetListingId ?? null]));
  const listings = new Map(
    (
      await api.readWhereIn<CallListing>(
        'listings',
        `id name status askingPrice ${MONEY} owner { ${NAME} ${PHONE} }`,
        'id',
        [...new Set([...listingOf.values()].filter((id): id is string => id !== null))],
      )
    ).map((listing) => [listing.id, listing]),
  );

  return tasks.map((task): Call => {
    const listingId = listingOf.get(task.id) ?? null;
    const listing = listingId ? listings.get(listingId) : undefined;
    const ownerName = fullName(listing?.owner?.name ?? null);
    const ownerPhone = phoneOf(listing?.owner?.phones ?? null);
    const detail = [ownerName ? isolate(ownerName) : null, ownerPhone ? isolate(ownerPhone) : null];
    const item: DecisionItem = {
      recordId: task.id,
      version: task.dueAt,
      line: listing ? about(FRESHNESS_TASKS[kind], listing.name ?? '') : (task.title ?? FRESHNESS_TASKS[kind]),
      detail: detail.filter(Boolean).join(' · ') || null,
      money: listing ? toPrice(listing.askingPrice) : UNKNOWN,
      dueAt: task.dueAt,
      open: listing ? { subject: 'listing', id: listing.id } : { subject: 'task', id: task.id },
    };
    return { item, listingStatus: listing?.status ?? null };
  });
};

const readCalls = async (api: Api, now: Date, kind: FreshnessTaskKind): Promise<DecisionItem[]> =>
  (await readCallRows(api, now, kind)).map(({ item }) => item);

// المالك أكد: the listing is confirmed again, then the task is closed. One write on the listing: an UNCONFIRMED
// one goes back to AVAILABLE with its new lastConfirmedAt, an AVAILABLE or RESERVED one only gets the date (the
// way the freshness job reads a confirmation: a newer lastConfirmedAt ends the period the call belonged to);
// a withdrawn one stays withdrawn. The listing goes first: if that write fails the task stays open and the
// click can be repeated, and once the listing is confirmed the freshness job closes the task anyway. Each write
// is guarded on what was read, so a call someone already settled or moved confirms nothing.
const approveCall = (kind: FreshnessTaskKind) => async (api: Api, recordId: string, now: Date) => {
  const [call] = await readCallRows(api, now, kind, recordId);
  if (!call) return false;
  const { item, listingStatus } = call;

  if (item.open.subject === 'listing' && (listingStatus === 'UNCONFIRMED' || listingStatus === 'AVAILABLE' || listingStatus === 'RESERVED')) {
    const confirmedAt = now.toISOString();
    const written = await api.updateByValueIds(
      'Listing',
      'Listings',
      [{ id: item.open.id, value: true }],
      () => (listingStatus === 'UNCONFIRMED' ? { status: 'AVAILABLE', lastConfirmedAt: confirmedAt } : { lastConfirmedAt: confirmedAt }),
      `status: { eq: ${listingStatus} }`,
    );
    if (!written.length) return false;
  }
  const closed = await api.updateByValueIds(
    'Task',
    'Tasks',
    [{ id: recordId, value: true }],
    () => ({ status: 'DONE' }),
    `status: { in: [TODO, IN_PROGRESS] }, dueAt: { eq: "${item.version}" }`,
  );
  return closed.length > 0;
};

// New matches ---------------------------------------------------------------------------------------------

const FIT_LABEL: Record<string, string> = {
  EXACT: 'في الميزانية',
  OVER_BUDGET: 'فوق الميزانية',
  PRICE_UNKNOWN: 'السعر مش معروف',
  OTHER_CURRENCY: 'بعملة تانية',
};

type MatchRow = {
  id: string;
  fit: string;
  createdAt: string;
  updatedAt: string;
  buyer: { name: FullName } | null;
  listing: { id: string; name: string | null; askingPrice: Money } | null;
  sighting: { id: string; name: string | null; price: Money; priceUnit: PriceUnit; sizeM2: number | null; property: { sizeM2: number | null } | null } | null;
};

// A sighting's price as a whole price (a per-metre price needs the size); another currency has no amount.
const sightingPrice = (sighting: NonNullable<MatchRow['sighting']>): Price => {
  // The Property's size wins; a group's sighting with no Property carries the post's (B15 slice 4).
  const total = sightingTotal(amount(sighting.price), sighting.priceUnit, sighting.property?.sizeM2 ?? sighting.sizeM2);
  return total === FOREIGN ? { amount: null, currency: sighting.price?.currencyCode ?? null } : { amount: total, currency: 'EGP' };
};

const MATCH_FIELDS = `id fit createdAt updatedAt buyer { ${NAME} } listing { id name askingPrice ${MONEY} }`;

// The read runs with the caller's role: one that can't read sightings (the مندوب, #82) gets the listing matches.
const readMatchRows = async (api: Api): Promise<MatchRow[]> => {
  try {
    return await api.readAll<MatchRow>('matches', `${MATCH_FIELDS} sighting { id name price ${MONEY} priceUnit sizeM2 property { sizeM2 } }`, '{ status: { eq: NEW } }');
  } catch (error) {
    if (!isPermissionDenied(error)) throw error;
    return (await api.readAll<MatchRow>('matches', MATCH_FIELDS, '{ status: { eq: NEW } }')).map((match) => ({ ...match, sighting: null }));
  }
};

const readMatches = async (api: Api): Promise<DecisionItem[]> => {
  const matches = await readMatchRows(api);
  // A trashed buyer, listing or sighting reads back as null: that match has nobody or nothing left to offer.
  const live = matches.filter((match) => match.buyer !== null && (match.listing !== null || match.sighting !== null));
  return live.map((match): DecisionItem => {
    const offer = match.listing?.name ?? match.sighting?.name ?? '';
    const buyer = fullName(match.buyer?.name ?? null);
    return {
      recordId: match.id,
      // Any edit of the match is a change a skip should not hide.
      version: match.updatedAt,
      line: buyer && offer ? `مطابقة جديدة: ${isolate(buyer)} ← ${isolate(offer)}` : about('مطابقة جديدة', buyer || offer),
      detail: FIT_LABEL[match.fit] ?? null,
      money: match.listing ? toPrice(match.listing.askingPrice) : match.sighting ? sightingPrice(match.sighting) : UNKNOWN,
      // An untouched match ages into urgency from the day it was made.
      dueAt: match.createdAt,
      open: { subject: 'match', id: match.id },
      ...(match.listing ? {} : { objects: [SIGHTING.object] }),
    };
  });
};

// اتعرضت عليه: the Match to OFFERED, guarded on it still being new (the only job write to a Match is to OFFERED
// too, src/jobs/proposals.ts), then a listing's Proposal in the offered log (#65), so the buyer is never matched
// to it again. One Proposal per match, so a second click logs nothing; if the log fails, the next match run
// logs it from the OFFERED status.
const approveMatch = async (api: Api, recordId: string, now: Date) => {
  const offered = await api.updateByValueIds('Match', 'Matches', [{ id: recordId, value: true }], () => ({ status: 'OFFERED' }), 'status: { eq: NEW }');
  if (!offered.length) return false;
  const [match] = await api.readWhereIn<{ id: string; name: string | null; buyerId: string | null; listingId: string | null }>(
    'matches',
    'id name buyerId listingId',
    'id',
    [recordId],
  );
  if (match?.buyerId && match.listingId) await logProposal(api, { id: match.id, name: match.name, buyerId: match.buyerId, listingId: match.listingId }, now);
  return true;
};

// Follow-ups ----------------------------------------------------------------------------------------------

type FollowUpPerson = ResponsePerson & {
  id: string;
  name: FullName;
  followUpAt: string;
  buyerStage: string | null;
  sellerStage: string | null;
  lostReason: string | null;
  priceWanted: Money;
  phones: Phones;
};

// The open wishes' biggest budget in pounds, null when none has one.
const biggestBudget = (budgets: readonly Money[]): Price => {
  const amounts = budgets.map(toPrice).filter((p) => p.amount !== null && (p.currency === null || p.currency === 'EGP'));
  return amounts.length ? { amount: Math.max(...amounts.map((p) => p.amount!)), currency: 'EGP' } : UNKNOWN;
};

const readFollowUps = async (api: Api, now: Date, only?: string): Promise<DecisionItem[]> => {
  const people = (
    await api.readAll<FollowUpPerson>(
      'people',
      `id ${NAME} followUpAt firstMessageAt bookedAt buyerStage sellerStage lostReason priceWanted ${MONEY} ${PHONE}`,
      `{ followUpAt: { lt: "${endOfToday(now)}" }${onlyId(only)} }`,
    )
  ).filter((person) => person.buyerStage !== 'LOST' && person.sellerStage !== 'LOST' && person.lostReason !== 'SPAM');
  const contacts = await readContacts(api, people.map((person) => person.id));
  const wishes = await api.readWhereIn<{ buyerId: string; status: string; budgetMax: Money }>(
    'wishes',
    `buyerId status budgetMax ${MONEY}`,
    'buyerId',
    people.map((person) => person.id),
  );

  return people.map((person): DecisionItem => {
    const asked = toPrice(person.priceWanted);
    const budgets = wishes.filter((w) => w.buyerId === person.id && w.status === 'ACTIVE').map((w) => w.budgetMax);
    const name = fullName(person.name);
    const phone = phoneOf(person.phones);
    const detail = [
      person.buyerStage ? `مشتري: ${stage('buyer', person.buyerStage)}` : null,
      person.sellerStage ? `بايع: ${stage('seller', person.sellerStage)}` : null,
      phone ? isolate(phone) : null,
    ];
    return {
      recordId: person.id,
      ...responseEvidence(person, contacts.get(person.id) ?? [], now, person.followUpAt),
      line: about('متابعة', name),
      detail: detail.filter(Boolean).join(' · ') || null,
      money: asked.amount !== null ? asked : biggestBudget(budgets),
      dueAt: person.followUpAt,
      open: { subject: 'person', id: person.id },
    };
  });
};

// اتابعت: logs the contact as a Call, then clears the date, guarded on the date that was read, so a date someone
// moved in the meantime stays. Without the Call the reminder chain would count from an older contact once the
// date is gone, and could nudge the lead the next morning. The Call's id holds the date, so a double click logs one.
const approveFollowUp = async (api: Api, recordId: string, now: Date, seen?: DecisionItem) => {
  const [item] = await readFollowUps(api, now, recordId);
  if (!item?.dueAt || (seen && (seen.recordId !== recordId || seen.version !== item.version))) return false;
  await logContact(api, `call.fromFollowUp.${recordId}.${item.dueAt}`, recordId, now);
  return (await api.updateByValueIds('Person', 'People', [{ id: recordId, value: true }], () => ({ followUpAt: null }), `followUpAt: { eq: "${item.dueAt}" }`)).length > 0;
};

// Suspected brokers --------------------------------------------------------------------------------------

type SuspectedBroker = { id: string; name: FullName; propertiesSeen: number | null; groupsSeen: number | null };

// People the broker job rates HIGH that nobody has decided about yet (brokerStatus empty: the jobs never write it).
const readBrokers = async (api: Api, only?: string): Promise<DecisionItem[]> => {
  const people = await api.readAll<SuspectedBroker>(
    'people',
    `id ${NAME} propertiesSeen groupsSeen`,
    `{ brokerLikelihood: { eq: HIGH }, brokerStatus: { is: NULL }${onlyId(only)} }`,
  );
  return people.map((person): DecisionItem => {
    const properties = person.propertiesSeen ?? 0;
    const groups = person.groupsSeen ?? 0;
    return {
      recordId: person.id,
      // A skip holds until the person is seen posting more (or in more groups).
      version: `${properties}.${groups}`,
      line: about('شكله سمسار', fullName(person.name)),
      detail: `${properties} شقق في ${groups} جروب`,
      money: UNKNOWN,
      dueAt: null,
      // The person page is where مش سمسار or وسيط معانا is picked.
      open: { subject: 'person', id: person.id },
    };
  });
};

// أيوه سمسار: a person's click, through the app token. Guarded on brokerStatus still empty, so a decision made on
// the person's page in the meantime stays.
const approveBroker = async (api: Api, recordId: string) =>
  (await api.updateByValueIds('Person', 'People', [{ id: recordId, value: true }], () => ({ brokerStatus: 'BROKER' }), 'brokerStatus: { is: NULL }')).length > 0;

// Visit photos ------------------------------------------------------------------------------------------

type VisitListing = {
  id: string;
  name: string | null;
  status: string;
  askingPrice: Money;
  visitedAt: string;
  visitPhoto: VisitPhoto;
  visitApprovedAt: string | null;
  visitApprovedFor: string | null;
};

// What the approve writes: both are locked for the seats (READ_ONLY_FIELDS).
const VISIT_APPROVAL = [
  { object: LISTING.object, field: LISTING.field.visitApprovedFor },
  { object: LISTING.object, field: LISTING.field.visitApprovedAt },
];

// Listings with a visit (time and photo) Mohamed has not approved (#114): never, or another time or photo than
// the one he approved. A sold or withdrawn listing shows no badge, so its photo waits for nobody. The photo is
// checked in code: Twenty filters a FILES field poorly.
const readVisitRows = async (api: Api, only?: string) =>
  (
    await api.readAll<VisitListing>(
      'listings',
      `id name status askingPrice ${MONEY} visitedAt visitPhoto { fileId } visitApprovedAt visitApprovedFor`,
      `{ visitedAt: { is: NOT_NULL }, status: { in: [AVAILABLE, RESERVED, UNCONFIRMED] }${onlyId(only)} }`,
    )
  ).flatMap((listing) => {
    const key = visitKey(listing.visitedAt, listing.visitPhoto);
    return key !== null && listing.visitApprovedFor !== key ? [{ ...listing, key }] : [];
  });

const readVisits = async (api: Api): Promise<DecisionItem[]> =>
  (await readVisitRows(api)).map((listing) => ({
    recordId: listing.id,
    // The visit he is shown: a skip holds, and an approve writes, only for this time and photo.
    version: listing.key,
    line: about('صورة زيارة مستنية موافقتك', listing.name ?? ''),
    detail: `زرناه ${dayLabel(listing.visitedAt)}`,
    money: toPrice(listing.askingPrice),
    dueAt: null,
    // The listing page holds the photo.
    open: { subject: 'listing', id: listing.id },
  }));

// الصورة تمام: Mohamed saw the photo; the badge's visited part turns true for exactly this visit (src/trust).
// Refused when the visit changed since the row he answered or it is already approved. The approval stores the key
// he saw, so a time or photo that changes after the write drops the badge again by itself; no read-back is needed.
// No guard filter: Twenty 2.9 answers "Data validation error" to an update filtered on visitApprovedFor (a read with
// the same filter works), and two approvals of one key write the same value anyway.
const approveVisit = async (api: Api, recordId: string, now: Date, seen?: DecisionItem) => {
  const [listing] = await readVisitRows(api, recordId);
  if (!seen || !listing || listing.key !== seen.version) return false;
  const written = await api.updateByValueIds(
    'Listing',
    'Listings',
    [{ id: recordId, value: true }],
    () => ({ visitApprovedFor: listing.key, visitApprovedAt: now.toISOString() }),
  );
  return written.length > 0;
};

type CrmDecision =
  | 'call.due'
  | 'call.escalation'
  | 'match.new'
  | 'followUp.due'
  | 'broker.suspected'
  | 'viewing.noFee'
  | 'lead.nudge'
  | 'lead.escalation'
  | 'lead.close'
  | 'booking.today'
  | 'viewing.toBook'
  | 'visit.approve';

export const CRM_DECISIONS: Record<CrmDecision, DecisionSpec> = {
  // The two kinds of owner call are two types, so the escalation ranks above the first call by its base urgency.
  'call.due': {
    label: 'مكالمة المالك',
    urgency: 2,
    access: { objects: [TASK_OBJECT, LISTING.object, PERSON_OBJECT], fields: [], money: [ASKING_PRICE] },
    read: (api, now) => readCalls(api, now, 'call'),
    approve: { label: 'المالك أكد', run: approveCall('call') },
  },
  'call.escalation': {
    label: 'مكالمة تانية للمالك',
    urgency: 3,
    access: { objects: [TASK_OBJECT, LISTING.object, PERSON_OBJECT], fields: [], money: [ASKING_PRICE] },
    read: (api, now) => readCalls(api, now, 'escalation'),
    approve: { label: 'المالك أكد', run: approveCall('escalation') },
  },
  'match.new': {
    label: 'مطابقة جديدة',
    urgency: 1.5,
    access: { objects: [MATCH.object, PERSON_OBJECT, LISTING.object, PROPOSAL.object], fields: [], money: [ASKING_PRICE] },
    read: (api) => readMatches(api),
    approve: { label: 'اتعرضت عليه', run: approveMatch },
  },
  'followUp.due': {
    label: 'متابعة',
    urgency: 2,
    access: {
      objects: [PERSON_OBJECT, WISH.object, CALL.object],
      fields: responseFields,
      money: [{ object: PERSON_OBJECT, field: PERSON.priceWanted }, { object: WISH.object, field: WISH.field.budgetMax }],
    },
    read: readFollowUps,
    approve: { label: 'اتابعت', run: approveFollowUp },
  },
  'broker.suspected': {
    label: 'شكله سمسار',
    urgency: 1,
    access: { objects: [PERSON_OBJECT], fields: [], money: [] },
    read: (api) => readBrokers(api),
    approve: { label: 'أيوه سمسار', run: approveBroker },
  },
  // The lead-lifecycle job's reminder tasks (src/jobs/lead-lifecycle.ts), one type per step.
  'lead.nudge': {
    label: 'عميل ساكت',
    urgency: 2,
    access: { objects: [TASK_OBJECT, PERSON_OBJECT, CALL.object], fields: responseFields, money: [] },
    read: (api, now) => readLeadReminders(api, now, 'nudge'),
    approve: { label: 'كلمته', run: approveLeadReminder('nudge') },
  },
  'lead.escalation': {
    label: 'لسه ساكت',
    urgency: 3,
    access: { objects: [TASK_OBJECT, PERSON_OBJECT, CALL.object], fields: responseFields, money: [] },
    read: (api, now) => readLeadReminders(api, now, 'escalation'),
    approve: { label: 'كلمته', run: approveLeadReminder('escalation') },
  },
  // No approve: marking a lead lost is the person's call, on the board.
  'lead.close': {
    label: 'نقفله ضاع؟',
    urgency: 2.5,
    access: { objects: [TASK_OBJECT, PERSON_OBJECT], fields: [], money: [] },
    read: (api, now) => readLeadReminders(api, now, 'close'),
    approve: null,
  },
  'booking.today': {
    label: 'معاد النهارده',
    urgency: 3,
    access: { objects: [PERSON_OBJECT], fields: [], money: [] },
    read: (api, now) => readBookings(api, now),
    approve: null,
  },
  // No approve: filling the fee % on the viewing settles it (#69).
  'viewing.noFee': {
    label: 'من غير عمولة',
    urgency: 2.5,
    access: { objects: [VIEWING.object, PERSON_OBJECT, LISTING.object], fields: [{ object: VIEWING.object, field: VIEWING.field.feePercent }], money: [ASKING_PRICE] },
    read: (api) => readViewingsWithoutFee(api),
    approve: null,
  },
  // No approve: booking the viewing settles it (src/command-center/crm/viewing-decisions.ts).
  'viewing.toBook': {
    label: 'معاينة تتحجز',
    urgency: 2,
    access: { objects: [PERSON_OBJECT, VIEWING.object], fields: [], money: [] },
    read: (api) => readViewingsToBook(api),
    approve: null,
  },
  // #114: Mohamed alone approves a visit photo; the seats read the fields but cannot write them (READ_ONLY_FIELDS).
  'visit.approve': {
    label: 'صورة الزيارة',
    urgency: 1.5,
    access: {
      objects: [LISTING.object],
      fields: [...VISIT_APPROVAL, { object: LISTING.object, field: LISTING.field.visitedAt }, { object: LISTING.object, field: LISTING.field.visitPhoto }],
      money: [ASKING_PRICE],
    },
    read: (api) => readVisits(api),
    approve: { label: 'الصورة تمام', run: approveVisit, fields: VISIT_APPROVAL },
  },
};
