import { randomUUID } from 'node:crypto';
import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';
import { validate as isUuid } from 'uuid';

import { DEAL, DEAL_B67, PERSON_B64, PERSON_B67, uid } from 'src/ids';
import { createApi, WITH_DELETED, egpAmount, egpMoney, isPermissionDenied, type Money } from 'src/jobs/api';
import { type DealType, type Stage } from 'src/jobs/deal-money';
import {
  MAX_REFERRAL_QUERY,
  MAX_REFERRAL_TERMS,
  REFERRAL_SALE_STAGES,
  type ReferralDeal,
  type ReferralObligation,
  type ReferralPerson,
  type ReferralRequest,
  type ReferralResponse,
} from 'src/jobs/referral';
import { STANDARD } from 'src/make-it-ours/state';
import { mayRead, readViewerAccess, type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Change = Extract<ReferralRequest, { action: 'approve' | 'settle' }>;
type Person = {
  id: string;
  name: { firstName: string | null; lastName: string | null } | null;
  referredById: string | null;
};
type Deal = {
  id: string;
  name: string | null;
  updatedAt: string;
  buyerId: string | null;
  stage: Stage;
  dealType: DealType;
  referrerId: string | null;
  referralReward: Money;
  referralRewardTerms: string | null;
  referralRewardStatus: 'OWED' | 'PAID' | null;
  referralRewardPaidAt: string | null;
  referralAgreementRevision: string | null;
};

const DEAL_FIELDS = `id name updatedAt buyerId stage dealType referrerId referralReward { amountMicros currencyCode }
  referralRewardTerms referralRewardStatus referralRewardPaidAt referralAgreementRevision`;
const PERSON_NAME_FIELDS = 'id name { firstName lastName }';
const PERSON_FIELDS = `${PERSON_NAME_FIELDS} referredById`;
const LIVE_PERSON = { deletedAt: { is: 'NULL' }, mergedIntoId: { is: 'NULL' } };
const D = DEAL.field;
const R = DEAL_B67;
const P = STANDARD.person;

const maySee = (viewer: ViewerAccess) => mayRead(viewer, [DEAL.object, P.object], [
  ...[D.name, D.updatedAt, D.buyer, D.stage, D.dealType, D.deletedAt, ...Object.values(R)].map((field) => ({ object: DEAL.object, field })),
  ...[P.fields.name, PERSON_B64.mergedInto, PERSON_B67.referredBy].map((field) => ({ object: P.object, field })),
]);
const mayChange = (viewer: ViewerAccess, action: Change['action']) => {
  const fields = action === 'approve'
    ? [R.referrer, R.referralReward, R.referralRewardTerms, R.referralRewardStatus, R.referralAgreementRevision]
    : [R.referralRewardStatus, R.referralRewardPaidAt];
  return viewer.canUpdate(DEAL.object) && fields.every((field) => viewer.canUpdateField(DEAL.object, field));
};

const validAmount = (value: number | null): value is number =>
  value !== null && value > 0 && Number.isSafeInteger(value) && Number.isSafeInteger(value * 1_000_000);
const validChange = (change: Change) =>
  isUuid(change.dealId) && isUuid(change.version) &&
  (change.action === 'settle' || (isUuid(change.recipientId) && validAmount(change.amount) &&
    typeof change.terms === 'string' && change.terms.trim().length > 0 && change.terms.trim().length <= MAX_REFERRAL_TERMS));

const personCard = ({ id, name }: Pick<Person, 'id' | 'name'>): ReferralPerson => ({
  id, name: [name?.firstName, name?.lastName].filter(Boolean).join(' ').trim() || id,
});

const agreedPeople = (deal: Deal) => {
  const [buyerId, introducerId, recipientId] = deal.referralAgreementRevision?.split(':') ?? [];
  return isUuid(buyerId) && isUuid(introducerId) && isUuid(recipientId) ? { buyerId, introducerId, recipientId } : undefined;
};

const dealPeople = async (api: Api, deals: Deal[], additionalIds: string[] = []) => {
  const fetchPeople = (ids: string[]) => api.readWhereIn<Person>(
    'people', PERSON_FIELDS, 'id', ids, 'deletedAt: { is: NULL }, mergedIntoId: { is: NULL }',
  );
  const initialIds = [...new Set([...additionalIds, ...deals.flatMap((deal) => [deal.buyerId, deal.referrerId, agreedPeople(deal)?.buyerId ?? null])]
    .filter((id): id is string => id !== null))];
  const people = new Map((await fetchPeople(initialIds)).map((person) => [person.id, person]));
  const introducerIds = [...new Set(deals.map((deal) =>
    agreedPeople(deal)?.introducerId ?? (deal.buyerId ? people.get(deal.buyerId)?.referredById : null))
    .filter((id): id is string => !!id && !people.has(id)))];
  for (const person of await fetchPeople(introducerIds)) people.set(person.id, person);
  const missing = deals.flatMap((deal) => {
    const agreed = agreedPeople(deal);
    return agreed ? [agreed.buyerId, agreed.introducerId].filter((id) => !people.has(id)) : [];
  });
  const successors = new Map<string, string>();
  let pending = [...new Set(missing)];
  while (pending.length) {
    const merged = await api.readWhereIn<{ id: string; mergedIntoId: string | null }>(
      'people', 'id mergedIntoId', 'id', pending, WITH_DELETED,
    );
    const targets = new Set<string>();
    for (const { id, mergedIntoId } of merged) {
      if (!mergedIntoId) continue;
      successors.set(id, mergedIntoId);
      if (!people.has(mergedIntoId) && !successors.has(mergedIntoId)) targets.add(mergedIntoId);
    }
    for (const person of await fetchPeople([...targets])) people.set(person.id, person);
    pending = [...targets].filter((id) => !people.has(id));
  }
  const atApproval = (id: string) => {
    const seen = new Set<string>();
    while (successors.has(id) && !seen.has(id)) {
      seen.add(id);
      id = successors.get(id)!;
    }
    return people.get(id);
  };
  return { people, atApproval };
};

const agreementTerms = (buyerId: string | null, introducerId: string | null, recipientId: string | null, amount: number | null, terms: string | null) =>
  uid(JSON.stringify([buyerId, introducerId, recipientId, amount, terms]));

const agreementVersion = (deal: Deal) =>
  uid(JSON.stringify([deal.referralAgreementRevision, deal.buyerId, deal.referrerId, deal.stage, deal.dealType]));

const paid = (deal: Deal) => deal.referralRewardStatus === 'PAID' || deal.referralRewardPaidAt !== null;

const card = (deal: Deal, { people, atApproval }: Awaited<ReturnType<typeof dealPeople>>, viewer: ViewerAccess): ReferralDeal => {
  const agreedWith = agreedPeople(deal);
  const buyerId = agreedWith?.buyerId ?? deal.buyerId;
  const buyer = buyerId ? atApproval(buyerId) : undefined;
  const introducerId = agreedWith?.introducerId ?? buyer?.referredById;
  const introducer = introducerId ? atApproval(introducerId) : undefined;
  const recipient = deal.referrerId ? people.get(deal.referrerId) : undefined;
  const amount = egpAmount(deal.referralReward);
  const terms = deal.referralRewardTerms;
  const revision = deal.referralAgreementRevision;
  const sale = deal.dealType === 'SALE' && REFERRAL_SALE_STAGES.includes(deal.stage);
  const eligible = sale && !!buyer && !!introducer && buyer.id !== introducer.id;
  const agreed = sale && agreedWith && deal.referrerId && validAmount(amount) && !!terms &&
    revision?.endsWith(`:${agreementTerms(agreedWith.buyerId, agreedWith.introducerId, agreedWith.recipientId, amount, terms)}`);
  const status = paid(deal) ? 'PAID' : agreed && deal.referralRewardStatus === 'OWED' ? 'OWED' : 'UNAPPROVED';
  const version = revision && status !== 'UNAPPROVED' ? agreementVersion(deal) : uid(JSON.stringify([
    deal.id, deal.buyerId, introducer?.id, deal.stage, deal.dealType, deal.referrerId,
    deal.referralReward?.amountMicros, deal.referralReward?.currencyCode, terms, deal.referralRewardStatus, revision,
  ]));

  return {
    id: deal.id,
    name: deal.name || deal.id,
    version,
    buyer: buyer ? personCard(buyer) : null,
    buyerChanged: !!agreedWith && buyer?.id !== deal.buyerId,
    introducer: introducer ? personCard(introducer) : null,
    recipient: recipient ? personCard(recipient) : null,
    recipientChanged: !!agreedWith && agreedWith.recipientId !== deal.referrerId,
    amount,
    terms,
    status,
    paidAt: deal.referralRewardPaidAt,
    canApprove: (eligible || status === 'OWED') && status !== 'PAID' && mayChange(viewer, 'approve'),
    canSettle: status === 'OWED' && !!recipient && agreedWith?.recipientId === recipient.id && mayChange(viewer, 'settle'),
  };
};

const board = async (api: Api, viewer: ViewerAccess): Promise<ReferralResponse> => {
  const deals = await api.readAll<Deal>('deals', DEAL_FIELDS);
  const parties = await dealPeople(api, deals);
  const cards: ReferralDeal[] = [];
  const obligations: ReferralObligation[] = [];
  for (const deal of deals) {
    const row = card(deal, parties, viewer);
    const hasReward = row.status !== 'UNAPPROVED' || deal.referrerId || deal.referralReward?.amountMicros != null ||
      deal.referralRewardStatus || deal.referralRewardTerms || deal.referralAgreementRevision;
    const introducedSale = row.introducer && row.buyer?.id !== row.introducer.id &&
      deal.dealType === 'SALE' && REFERRAL_SALE_STAGES.includes(deal.stage);
    if (!hasReward && !introducedSale) continue;
    cards.push(row);
    if (row.status === 'OWED' && row.amount !== null) {
      obligations.push({ id: `referral:${row.id}`, kind: 'referral', dealId: row.id, amount: row.amount });
    }
  }
  return { deals: cards, obligations, subtotal: obligations.reduce((sum, row) => sum + row.amount, 0) };
};

const search = async (api: Api, query: string) => {
  const terms = query.split(/\s+/).filter(Boolean);
  const filter = {
    ...LIVE_PERSON,
    ...(terms.length ? { and: terms.map((term) => {
      const ilike = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      return { or: [{ name: { firstName: { ilike } } }, { name: { lastName: { ilike } } }] };
    }) } : {}),
  };
  const response = await api.gql<{ people: { edges: { node: Pick<Person, 'id' | 'name'> }[] } }>(
    `query($filter: PersonFilterInput!) { people(first: 20, filter: $filter) { edges { node { ${PERSON_NAME_FIELDS} } } } }`,
    { filter },
  );
  return response.people.edges.map(({ node }) => personCard(node));
};

const exact = (value: string | number | null | undefined) =>
  value === null || value === undefined ? { is: 'NULL' } : { eq: value };

const write = async (api: Api, deal: Deal, data: Record<string, unknown>) => {
  const filter = {
    id: exact(deal.id),
    deletedAt: { is: 'NULL' },
    buyerId: exact(deal.buyerId),
    stage: exact(deal.stage),
    dealType: exact(deal.dealType),
    referrerId: exact(deal.referrerId),
    ...(deal.referralAgreementRevision && deal.referralRewardTerms
      ? { referralAgreementRevision: exact(deal.referralAgreementRevision), referralRewardTerms: exact(deal.referralRewardTerms) }
      : { and: [
          { updatedAt: { gte: deal.updatedAt } },
          { updatedAt: { lt: new Date(Date.parse(deal.updatedAt) + 1).toISOString() } },
        ] }),
    referralRewardStatus: exact(deal.referralRewardStatus),
    referralRewardPaidAt: { is: 'NULL' },
    referralReward: {
      amountMicros: exact(deal.referralReward?.amountMicros == null ? null : Number(deal.referralReward.amountMicros)),
      currencyCode: exact(deal.referralReward?.currencyCode),
    },
  };
  const result = await api.gql<{ updateDeals: { id: string }[] }>(
    'mutation($filter: DealFilterInput!, $data: DealUpdateInput!) { updateDeals(filter: $filter, data: $data) { id } }',
    { filter, data },
  );
  return result.updateDeals.length === 1;
};

const settledVersion = (deal: Deal | undefined, version: string) =>
  deal?.referralRewardStatus === 'PAID' && !!deal.referralRewardPaidAt &&
  !!deal.referralAgreementRevision && agreementVersion(deal) === version;

const save = async (api: Api, viewer: ViewerAccess, change: Change) => {
  const readDeal = async () => (await api.readWhereIn<Deal>('deals', DEAL_FIELDS, 'id', [change.dealId]))[0];
  const deal = await readDeal();
  if (!deal) return false;
  if (change.action === 'settle' && settledVersion(deal, change.version)) return true;

  const parties = await dealPeople(api, [deal], change.action === 'approve' ? [change.recipientId] : []);
  const row = card(deal, parties, viewer);
  if (change.action === 'approve' && agreedPeople(deal)?.recipientId === change.recipientId && row.status === 'OWED' && row.recipient?.id === change.recipientId &&
      row.amount === change.amount && row.terms === change.terms.trim()) return true;
  if (row.version !== change.version) return false;
  if (change.action === 'settle') {
    if (!row.canSettle) return false;
    if (await write(api, deal, { referralRewardStatus: 'PAID', referralRewardPaidAt: new Date().toISOString() })) return true;
    return settledVersion(await readDeal(), change.version);
  }

  const original = agreedPeople(deal);
  const buyerId = original?.buyerId ?? row.buyer?.id;
  const introducerId = original?.introducerId ?? row.introducer?.id;
  if (!row.canApprove || !buyerId || !introducerId || !parties.people.has(change.recipientId)) return false;
  const terms = change.terms.trim();
  const fingerprint = agreementTerms(buyerId, introducerId, change.recipientId, change.amount, terms);
  return write(api, deal, {
    referrerId: change.recipientId,
    referralReward: egpMoney(change.amount),
    referralRewardStatus: 'OWED',
    referralRewardTerms: terms,
    referralAgreementRevision: `${buyerId}:${introducerId}:${change.recipientId}:${randomUUID()}:${fingerprint}`,
  });
};

const errorResponse = (error: NonNullable<ReferralResponse['error']>): ReferralResponse =>
  ({ deals: null, obligations: [], subtotal: 0, error });

const handler = async ({ body }: RoutePayload<ReferralRequest>): Promise<ReferralResponse> => {
  const api = createApi();
  const viewer = await readViewerAccess(api);
  if (!maySee(viewer)) return errorResponse('forbidden');
  try {
    switch (body?.action) {
      case undefined:
      case 'read':
        return await board(api, viewer);
      case 'search':
        if (typeof body.query !== 'string' || body.query.length > MAX_REFERRAL_QUERY) return errorResponse('invalid');
        return { deals: null, obligations: [], subtotal: 0, people: await search(api, body.query.trim()) };
      case 'approve':
      case 'settle':
        if (!validChange(body)) return errorResponse('invalid');
        if (!mayChange(viewer, body.action)) return errorResponse('forbidden');
        return await save(api, viewer, body) ? await board(api, viewer) : errorResponse('conflict');
      default:
        return errorResponse('invalid');
    }
  } catch (error) {
    if (isPermissionDenied(error)) return errorResponse('forbidden');
    throw error;
  }
};

export default defineLogicFunction({
  universalIdentifier: uid('logicFunction.referral'),
  name: 'referral',
  description: 'Approve and record a single simulated settlement for a referral reward',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/referral', httpMethod: 'POST', isAuthRequired: true },
});
