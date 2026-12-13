import { defineLogicFunction } from 'twenty-sdk/define';

import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION_B68 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { nurtureDays, planNurture, type NurturePerson } from 'src/jobs/nurture';
import { tracked } from 'src/running/track';

type PersonRow = Omit<NurturePerson, 'createdAt' | 'lastContactAt' | 'nurtureDueAt'> & {
  createdAt: string;
  lastContactAt: string | null;
  nurtureDueAt: string | null;
};

const PERSON_FIELDS = 'id createdAt buyerStage sellerStage brokerStatus lostReason nurtureGroup lastContactAt nurtureDueAt';
const date = (value: string | null) => (value === null ? null : new Date(value));

// Daily: marks owners and past clients with their last contact and the day they are due for the monthly
// home-value message, and clears anyone who left both groups. The list is the people view تواصل شهري; nothing
// is sent from here. `payload.now` is the verify steps' clock.
const handler = async (payload?: { now?: string }) => {
  const started = Date.now();
  const now = payload?.now ? new Date(payload.now) : new Date(started);
  const days = nurtureDays(process.env.NURTURE_DAYS);
  const api = createApi();

  const listings = await api.readAll<{ ownerId: string }>('listings', 'ownerId', '{ ownerId: { is: NOT_NULL } }');
  const deals = await api.readAll<{ buyerId: string | null; sellerId: string | null; stage: string; agreedAt: string }>('deals', 'buyerId sellerId stage agreedAt');
  const ownerIds = new Set(listings.map((l) => l.ownerId));
  const partyIds = [...new Set([...ownerIds, ...deals.flatMap((d) => [d.buyerId, d.sellerId]).filter((id): id is string => id !== null)])];

  // Everyone who may be in a group, plus everyone marked before, so a person who left is cleared.
  const byId = new Map<string, PersonRow>();
  const staged = await api.readAll<PersonRow>(
    'people',
    PERSON_FIELDS,
    '{ or: [{ sellerStage: { is: NOT_NULL } }, { buyerStage: { in: [DEAL] } }, { nurtureGroup: { is: NOT_NULL } }] }',
  );
  for (const row of [...staged, ...(await api.readWhereIn<PersonRow>('people', PERSON_FIELDS, 'id', partyIds))]) byId.set(row.id, row);
  const people: NurturePerson[] = [...byId.values()].map((row) => ({
    ...row,
    createdAt: new Date(row.createdAt),
    lastContactAt: date(row.lastContactAt),
    nurtureDueAt: date(row.nurtureDueAt),
  }));

  const ids = people.map((p) => p.id);
  const calls = await api.readWhereIn<{ personId: string; calledAt: string; outcome: string | null }>('calls', 'personId calledAt outcome', 'personId', ids);
  const questions = await api.readWhereIn<{ askedById: string; askedAt: string }>('listingQuestions', 'askedById askedAt', 'askedById', ids);

  const changes = planNurture(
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
  const written = await api.updateByValue('Person', 'People', changes, (value) => value);

  const summary = {
    read: { days, people: people.length, listingsWithOwner: listings.length, deals: deals.length, calls: calls.length, questions: questions.length },
    written: { people: written },
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };
  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B68.nurture,
  name: 'nurture',
  description: 'Daily: mark owners and past clients with no contact in NURTURE_DAYS for the monthly home-value message',
  timeoutSeconds: 120,
  handler: tracked(crm, 'nurture', handler),
  // 06:45 worker local time, after lead-lifecycle: the list is ready in the morning.
  cronTriggerSettings: { pattern: '45 6 * * *' },
});
