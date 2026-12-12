import { lastContact } from 'src/jobs/lead-lifecycle';

// The nurture list (#68): owners and past clients we have not talked to in NURTURE_DAYS, for the monthly
// home-value message. The job only marks who is due; it never sends anything. Each person's due date is stored
// (last contact + N days), so the view's "in the past" filter moves with the clock and a row is rewritten only
// when a contact, a deal or the group changes.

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

export type NurtureDeal = { buyerId: string | null; sellerId: string | null; stage: string; agreedAt: Date };

export type NurtureFacts = {
  // Owners of a listing that is not in the trash.
  ownerIds: ReadonlySet<string>;
  deals: readonly NurtureDeal[];
  calls: readonly { personId: string; calledAt: Date; outcome: string | null }[];
  questions: readonly { askedById: string; askedAt: Date }[];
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
const latest = (dates: readonly Date[]) =>
  dates.reduce<Date | null>((best, date) => (best === null || date.getTime() > best.getTime() ? date : best), null);

// The rows whose group, last contact or due date differ from what they hold. A person who left both groups is
// cleared, so they drop off the list.
export const planNurture = (people: readonly NurturePerson[], facts: NurtureFacts, days: number, now: Date): NurtureChange[] => {
  const callsOf = new Map<string, NurtureFacts['calls'][number][]>();
  for (const call of facts.calls) callsOf.set(call.personId, [...(callsOf.get(call.personId) ?? []), call]);
  const askedOf = new Map<string, Date[]>();
  for (const question of facts.questions) askedOf.set(question.askedById, [...(askedOf.get(question.askedById) ?? []), question.askedAt]);
  const closed = new Set<string>();
  const dealsAt = new Map<string, Date[]>();
  for (const deal of facts.deals) {
    for (const id of [deal.buyerId, deal.sellerId]) {
      if (id === null) continue;
      if (deal.stage === 'CLOSED') closed.add(id);
      if (deal.agreedAt.getTime() <= now.getTime()) dealsAt.set(id, [...(dealsAt.get(id) ?? []), deal.agreedAt]);
    }
  }

  return people.flatMap((person): NurtureChange[] => {
    const group = nurtureGroupOf(person, facts.ownerIds.has(person.id), closed.has(person.id));
    const talked = group
      ? lastContact({ createdAt: person.createdAt, calls: callsOf.get(person.id) ?? [], questionsAskedAt: askedOf.get(person.id) ?? [], followUpAt: null, bookedAt: null }, now)
      : null;
    const contact = group ? latest([...(talked ? [talked] : []), ...(dealsAt.get(person.id) ?? [])]) : null;
    const due = group ? new Date((contact ?? person.createdAt).getTime() + days * DAY_MS) : null;
    const same =
      person.nurtureGroup === group && time(person.lastContactAt) === time(contact) && time(person.nurtureDueAt) === time(due);
    return same
      ? []
      : [{ id: person.id, value: { nurtureGroup: group, lastContactAt: contact?.toISOString() ?? null, nurtureDueAt: due?.toISOString() ?? null } }];
  });
};
