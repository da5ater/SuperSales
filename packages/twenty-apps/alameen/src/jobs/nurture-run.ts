import { type createApi } from 'src/jobs/api';
import { calculateNurture, nurtureDays, type NurturePerson } from 'src/jobs/nurture';

type PersonRow = Omit<NurturePerson, 'createdAt' | 'lastContactAt' | 'nurtureDueAt'> & {
  name: { firstName: string; lastName: string } | null;
  createdAt: string;
  lastContactAt: string | null;
  nurtureDueAt: string | null;
};

const PERSON_FIELDS = 'id name { firstName lastName } createdAt buyerStage sellerStage brokerStatus lostReason nurtureGroup lastContactAt nurtureDueAt';
const date = (value: string | null) => (value === null ? null : new Date(value));

export const readNurture = async (api: ReturnType<typeof createApi>, now: Date, id?: string) => {
  const days = nurtureDays(process.env.NURTURE_DAYS);
  const listings = await api.readAll<{ ownerId: string }>('listings', 'ownerId', id ? `{ ownerId: { eq: "${id}" } }` : '{ ownerId: { is: NOT_NULL } }');
  const deals = await api.readAll<{ id: string; buyerId: string | null; sellerId: string | null; stage: string; agreedAt: string }>('deals', 'id buyerId sellerId stage agreedAt',
    id ? `{ or: [{ buyerId: { eq: "${id}" } }, { sellerId: { eq: "${id}" } }] }` : undefined);
  const ownerIds = new Set(listings.map((l) => l.ownerId));
  const partyIds = [...new Set([...ownerIds, ...deals.flatMap((d) => [d.buyerId, d.sellerId]).filter((id): id is string => id !== null)])];

  const byId = new Map<string, PersonRow>();
  const candidatesAndPreviouslyGrouped = id ? await api.readWhereIn<PersonRow>('people', PERSON_FIELDS, 'id', [id]) : await api.readAll<PersonRow>(
    'people',
    PERSON_FIELDS,
    '{ or: [{ sellerStage: { is: NOT_NULL } }, { buyerStage: { in: [DEAL] } }, { nurtureGroup: { is: NOT_NULL } }] }',
  );
  for (const row of [...candidatesAndPreviouslyGrouped, ...(id ? [] : await api.readWhereIn<PersonRow>('people', PERSON_FIELDS, 'id', partyIds))]) byId.set(row.id, row);
  const people: NurturePerson[] = [...byId.values()].map((row) => ({
    ...row,
    createdAt: new Date(row.createdAt),
    lastContactAt: date(row.lastContactAt),
    nurtureDueAt: date(row.nurtureDueAt),
  }));

  const ids = people.map((p) => p.id);
  const calls = await api.readWhereIn<{ id: string; personId: string; calledAt: string; outcome: string | null }>('calls', 'id personId calledAt outcome', 'personId', ids);
  const questions = await api.readWhereIn<{ id: string; askedById: string; askedAt: string }>('listingQuestions', 'id askedById askedAt', 'askedById', ids);

  const result = calculateNurture(
    people,
    {
      ownerIds,
      deals: deals.map((d) => ({ ...d, agreedAt: new Date(d.agreedAt) })),
      calls: calls.map((c) => ({ ...c, calledAt: new Date(c.calledAt) })),
      questions: questions.map((q) => ({ ...q, askedAt: new Date(q.askedAt) })),
    },
    days,
    now,
  );
  return {
    changes: result.changes,
    followUps: result.followUps.map((item) => {
      const name = byId.get(item.id)!.name;
      return { ...item, name: [name?.firstName, name?.lastName].filter(Boolean).join(' ') };
    }),
    read: { days, people: people.length, listingsWithOwner: listings.length, deals: deals.length, calls: calls.length, questions: questions.length },
  };
};
