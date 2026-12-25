const DAY_MS = 86_400_000;
export const NURTURE_DAYS_DEFAULT = 30;

export type NurtureGroup = 'OWNER' | 'PAST_CLIENT';

// NURTURE_DAYS from Settings: a whole number of days from 1 to 365, else the default.
export const nurtureDays = (raw: string | undefined): number => {
  const days = Number(raw?.trim());
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : NURTURE_DAYS_DEFAULT;
};

export type NurturePerson = {
  id: string;
  createdAt: Date;
  buyerStage: string | null;
  sellerStage: string | null;
  brokerStatus: string | null;
  lostReason: string | null;
  // What the row holds now, so only changes are written.
  nurtureGroup: string | null;
  lastContactAt: Date | null;
  nurtureDueAt: Date | null;
};

export type NurtureDeal = { id: string; buyerId: string | null; sellerId: string | null; stage: string; agreedAt: Date };

export type NurtureFacts = {
  // Owners of a listing that is not in the trash.
  ownerIds: ReadonlySet<string>;
  deals: readonly NurtureDeal[];
  calls: readonly { id: string; personId: string; calledAt: Date; outcome: string | null }[];
  questions: readonly { id: string; askedById: string; askedAt: Date }[];
};

// Brokers, our own realtors and spam get no home-value message. A closed deal (or a buyer at صفقة) makes a past
// client, which wins over owner; anyone who owns a listing or ever came to us as a seller is an owner.
export const nurtureGroupOf = (person: NurturePerson, owner: boolean, closedDeal: boolean): NurtureGroup | null => {
  if (person.brokerStatus === 'BROKER' || person.brokerStatus === 'OUR_REALTOR' || person.lostReason === 'SPAM') return null;
  if (closedDeal || person.buyerStage === 'DEAL') return 'PAST_CLIENT';
  if (owner || person.sellerStage !== null) return 'OWNER';
  return null;
};

export type NurtureRow = { nurtureGroup: NurtureGroup | null; lastContactAt: string | null; nurtureDueAt: string | null };
export type NurtureChange = { id: string; value: NurtureRow };

const time = (date: Date | null) => date?.getTime() ?? null;

export type FollowUp = {
  id: string;
  group: NurtureGroup;
  source: { kind: 'person' | 'call' | 'listingQuestion' | 'deal'; id: string; at: string };
  elapsed: number;
  days: number;
  dueAt: string;
  due: boolean;
  version: string;
};

const reached = new Set(['SPOKE', 'INTERESTED', 'NOT_INTERESTED', 'BOOKED', 'CALL_BACK']);

export const calculateNurture = (people: readonly NurturePerson[], facts: NurtureFacts, days: number, now: Date) => {
  const latest = new Map<string, FollowUp['source']>();
  const closed = new Set<string>();
  const observe = (personId: string, kind: FollowUp['source']['kind'], id: string, date: Date) => {
    if (!(date <= now)) return;
    const at = date.toISOString();
    const previous = latest.get(personId);
    if (!previous || at > previous.at || (at === previous.at && id > previous.id)) latest.set(personId, { kind, id, at });
  };
  for (const call of facts.calls) {
    if (call.outcome && reached.has(call.outcome)) observe(call.personId, 'call', call.id, call.calledAt);
  }
  for (const question of facts.questions) observe(question.askedById, 'listingQuestion', question.id, question.askedAt);
  for (const deal of facts.deals) {
    for (const id of [deal.buyerId, deal.sellerId]) {
      if (!id) continue;
      if (deal.stage === 'CLOSED') closed.add(id);
      observe(id, 'deal', deal.id, deal.agreedAt);
    }
  }

  const changes: NurtureChange[] = [];
  const followUps: FollowUp[] = [];
  for (const person of people) {
    const { id } = person;
    const group = nurtureGroupOf(person, facts.ownerIds.has(id), closed.has(id));
    const contact = group ? latest.get(id) : undefined;
    const source = contact ?? { kind: 'person' as const, id, at: person.createdAt.toISOString() };
    const from = Date.parse(source.at);
    const dueAt = new Date(from + days * DAY_MS).toISOString();
    if (group) {
      followUps.push({
        id, group, source, days, dueAt,
        elapsed: Math.floor((now.getTime() - from) / DAY_MS),
        due: Date.parse(dueAt) <= now.getTime(),
        version: [group, source.kind, source.id, source.at, days].join('|'),
      });
    }
    if (person.nurtureGroup !== group || time(person.lastContactAt) !== (contact ? from : null)
      || time(person.nurtureDueAt) !== (group ? Date.parse(dueAt) : null)) {
      changes.push({ id, value: { nurtureGroup: group, lastContactAt: contact?.at ?? null, nurtureDueAt: group ? dueAt : null } });
    }
  }
  return { changes, followUps };
};
