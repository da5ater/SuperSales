import { type Side } from 'src/command-center/crm/labels';
import { type BUYER_STAGES } from 'src/fields/person-buyer-stage.field';
import { type SELLER_STAGES } from 'src/fields/person-seller-stage.field';
import { uid } from 'src/ids';

// The lead reminder chain (#57) and the first-reply time (#61). The chain keeps no step of its own: each run
// derives it from the contacts (Calls, questions the lead asked), the lead's plan (followUpAt, bookedAt), the
// chain's Task rows (ids derived from person, side, stage, period and step) and the clock. A new contact or a
// stage move starts a new period, whose tasks get new ids; the old period's open tasks are then settled.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export type ChainStep = 'nudge' | 'escalation' | 'close';
export const CHAIN_STEPS: readonly ChainStep[] = ['nudge', 'escalation', 'close'];
export type Reason = 'quiet' | 'noCallBooked' | 'midIntake' | 'missedBooking' | 'noBookingTime';

// Days: `nudge` from the period's anchor, `escalate` from the nudge task's createdAt, `close` from the
// escalation task's. Each step counts from the one before, so a lead found 60 days silent gets a nudge first.
type Rule = { nudge: number; escalate: number; close: number; reason: Reason };
type BuyerStage = (typeof BUYER_STAGES)[number][0];
type SellerStage = (typeof SELLER_STAGES)[number][0];

// No rule: buyer DEAL and LOST, seller LISTED (listing freshness owns it) and LOST.
export const CHAIN: { buyer: Partial<Record<BuyerStage, Rule>>; seller: Partial<Record<SellerStage, Rule>> } = {
  buyer: {
    STARTED: { nudge: 2, escalate: 3, close: 7, reason: 'quiet' },
    QUALIFIED: { nudge: 1, escalate: 2, close: 7, reason: 'noCallBooked' },
    CALL_BOOKED: { nudge: 1, escalate: 2, close: 7, reason: 'missedBooking' },
    CALL: { nudge: 3, escalate: 4, close: 7, reason: 'quiet' },
    FEE_AGREED: { nudge: 3, escalate: 4, close: 14, reason: 'quiet' },
    VIEWING: { nudge: 3, escalate: 4, close: 14, reason: 'quiet' },
  },
  seller: {
    STARTED: { nudge: 2, escalate: 3, close: 7, reason: 'midIntake' },
    QUALIFIED: { nudge: 1, escalate: 2, close: 7, reason: 'noCallBooked' },
    CALL: { nudge: 2, escalate: 3, close: 7, reason: 'midIntake' },
    SHOOT_BOOKED: { nudge: 1, escalate: 2, close: 7, reason: 'missedBooking' },
  },
};
const BOOKED_STAGES = new Set(['CALL_BOOKED', 'SHOOT_BOOKED']);

// Task.taskKind of each step: the decisions queue and this job find the tasks by it.
export const LEAD_TASK_KIND = {
  nudge: 'LEAD_NUDGE',
  escalation: 'LEAD_ESCALATION',
  close: 'LEAD_CLOSE',
} as const satisfies Record<ChainStep, string>;

export const STEP_LINE: Record<ChainStep, string> = { nudge: 'عميل ساكت', escalation: 'لسه ساكت', close: 'نقفله ضاع؟' };
export const REASON_LINE: Record<Reason, string> = {
  quiet: 'مفيش تواصل',
  noCallBooked: 'مؤهل ومفيش مكالمة محجوزة',
  midIntake: 'بايع وقف في النص',
  missedBooking: 'المعاد عدى ومفيش مكالمة',
  noBookingTime: 'محجوز ومفيش معاد متسجل',
};

// An unanswered call or a wrong number is not contact: the chain keeps escalating after it.
const NOT_CONTACT = new Set(['NO_ANSWER', 'WRONG_NUMBER']);

export type ContactFacts = {
  // The person row's: the baseline of a lead nobody contacted yet.
  createdAt: Date;
  calls: readonly { calledAt: Date; outcome: string | null }[];
  // ListingQuestion.askedAt of the questions this person asked.
  questionsAskedAt: readonly Date[];
  followUpAt: Date | null;
  bookedAt: Date | null;
};

const latest = (dates: readonly Date[]): Date | null =>
  dates.reduce<Date | null>((best, date) => (best === null || date.getTime() > best.getTime() ? date : best), null);
const isPast = (date: Date | null, now: Date): date is Date => date !== null && date.getTime() <= now.getTime();

// The last contact at or before now: a Call whose outcome is not NO_ANSWER or WRONG_NUMBER (a call with no
// outcome counts: logged, result not recorded), or a question the person asked. updatedAt is never read.
export const lastContact = (facts: ContactFacts, now: Date): Date | null =>
  latest([
    ...facts.calls.filter((call) => isPast(call.calledAt, now) && !NOT_CONTACT.has(call.outcome ?? '')).map((call) => call.calledAt),
    ...facts.questionsAskedAt.filter((asked) => isPast(asked, now)),
  ]);

// Where the current period starts: the latest of createdAt, the last contact, and a follow-up or booked time
// once it has passed (an overdue follow-up is reminder zero, and the chain escalates it).
export const anchorOf = (facts: ContactFacts, now: Date): Date =>
  latest([facts.createdAt, lastContact(facts, now), facts.followUpAt, facts.bookedAt].filter((date): date is Date => isPast(date, now))) ??
  facts.createdAt;

// The lead has a plan in the future.
export const isPaused = (facts: ContactFacts, now: Date) =>
  (facts.followUpAt?.getTime() ?? 0) > now.getTime() || (facts.bookedAt?.getTime() ?? 0) > now.getTime();

export const leadTaskId = (p: { personId: string; side: Side; stage: string; anchor: Date }, step: ChainStep) =>
  uid(`lead.${step}.${p.side}.${p.personId}.${p.stage}.${p.anchor.toISOString()}`);

export type ChainInput = {
  personId: string;
  side: Side;
  stage: string;
  lostReason: string | null;
  facts: ContactFacts;
  // This period's tasks by step, trashed ones included: a task a person deleted still counts as that step done.
  tasks: Partial<Record<ChainStep, { createdAt: Date }>>;
};

export type ChainOutcome = { kind: 'none' } | { kind: 'step'; step: ChainStep; anchor: Date; reason: Reason; silentDays: number };

// The live period of a side, or null when it has no chain: no rule for the stage, SPAM, or a plan in the future.
export const livePeriod = (input: Omit<ChainInput, 'tasks'>, now: Date) => {
  const rule: Rule | undefined = (CHAIN[input.side] as Record<string, Rule | undefined>)[input.stage];
  if (!rule || input.lostReason === 'SPAM' || isPaused(input.facts, now)) return null;
  const anchor = anchorOf(input.facts, now);
  const reason: Reason = BOOKED_STAGES.has(input.stage) && input.facts.bookedAt === null ? 'noBookingTime' : rule.reason;
  const ids = Object.fromEntries(CHAIN_STEPS.map((step) => [step, leadTaskId({ ...input, anchor }, step)])) as Record<ChainStep, string>;
  return { rule, anchor, reason, ids };
};

export const silentDays = (anchor: Date, at: Date) => Math.floor((at.getTime() - anchor.getTime()) / DAY_MS);

// The step due now, if any: at most one per run, each counted from the step before it.
export const chainStep = (input: ChainInput, now: Date): ChainOutcome => {
  const period = livePeriod(input, now);
  if (!period) return { kind: 'none' };
  const { rule, anchor, reason } = period;
  const due = (step: ChainStep, from: Date, days: number): ChainOutcome =>
    now.getTime() - from.getTime() >= days * DAY_MS ? { kind: 'step', step, anchor, reason, silentDays: silentDays(anchor, now) } : { kind: 'none' };
  const { nudge, escalation, close } = input.tasks;

  if (!nudge) return due('nudge', anchor, rule.nudge);
  if (!escalation) return due('escalation', nudge.createdAt, rule.escalate);
  if (!close) return due('close', escalation.createdAt, rule.close);
  return { kind: 'none' };
};

// The ids of the live period's three steps; an open LEAD_* task that is none of any person's is settled.
export const liveTaskIds = (input: Omit<ChainInput, 'tasks'>, now: Date): string[] => {
  const period = livePeriod(input, now);
  return period ? CHAIN_STEPS.map((step) => period.ids[step]) : [];
};

export const leadTaskTitle = (step: ChainStep, reason: Reason, name: string) =>
  `${STEP_LINE[step]} · ${REASON_LINE[reason]}${name.trim() ? `: ${name.trim()}` : ''}`;

// First reply (#61) -----------------------------------------------------------------------------------------

export const REPLY_PROMISE_MINUTES = 5;
// This slice's ship date. People created before it were often typed in after the fact, so their createdAt is no
// inbound time: they are measured only once someone fills firstMessageAt.
export const REPLY_TRACKING_SINCE = new Date('2026-12-10T00:00:00Z');

export type ReplySpeed = 'IN_5' | 'LATE' | 'NO_REPLY';

// When the lead first wrote, or null when not known or when we started the conversation.
export const inboundAt = (p: { createdAt: Date; firstMessageAt: Date | null; leadSource: string | null }): Date | null => {
  if (p.leadSource === 'DIRECT_OUTREACH') return null;
  if (p.firstMessageAt) return p.firstMessageAt;
  return p.createdAt.getTime() >= REPLY_TRACKING_SINCE.getTime() ? p.createdAt : null;
};

// Our first call of any outcome (an unanswered call is still our reply), up to now, never before the message.
export const firstReplyFromCalls = (calls: readonly { calledAt: Date }[], inbound: Date, now: Date): Date | null => {
  const earliest = calls
    .map((call) => call.calledAt)
    .filter((calledAt) => isPast(calledAt, now))
    .reduce<Date | null>((best, date) => (best === null || date.getTime() < best.getTime() ? date : best), null);
  return earliest && new Date(Math.max(earliest.getTime(), inbound.getTime()));
};

// IN_5: replied within 5:00 exactly. LATE: later. NO_REPLY: more than 5 minutes and no reply recorded. null: not
// measured (no inbound time, or we started it), or still inside the 5 minutes with no reply.
export const replySpeed = (inbound: Date | null, firstReplyAt: Date | null, now: Date): ReplySpeed | null => {
  if (!inbound) return null;
  const promise = REPLY_PROMISE_MINUTES * MINUTE_MS;
  if (firstReplyAt) return Math.max(0, firstReplyAt.getTime() - inbound.getTime()) <= promise ? 'IN_5' : 'LATE';
  return now.getTime() - inbound.getTime() > promise ? 'NO_REPLY' : null;
};

export const replyMinutes = (inbound: Date, firstReplyAt: Date) => Math.round(Math.max(0, firstReplyAt.getTime() - inbound.getTime()) / MINUTE_MS);

// One run's plan, before the tasks are read --------------------------------------------------------------

export type LeadPerson = {
  id: string;
  name: string;
  createdAt: Date;
  buyerStage: string | null;
  sellerStage: string | null;
  lostReason: string | null;
  followUpAt: Date | null;
  bookedAt: Date | null;
  leadSource: string | null;
  firstMessageAt: Date | null;
  firstReplyAt: Date | null;
  replySpeed: string | null;
};

export type LeadChain = Omit<ChainInput, 'tasks'> & { name: string };

export type LeadReply = {
  personId: string;
  name: string;
  inbound: Date | null;
  // Set when the job fills an empty firstReplyAt from the calls.
  fillFirstReplyAt: Date | null;
  // The value the person row has, and the one it should have.
  speedRead: string | null;
  speed: ReplySpeed | null;
  // What the speed was computed from: the row's firstReplyAt, or the one being filled.
  firstReplyAt: Date | null;
};

const groupBy = <T>(rows: readonly T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
};

// Each side with a stage is a chain; each person a reply measurement.
export const planLeads = (
  people: readonly LeadPerson[],
  calls: readonly { personId: string; calledAt: Date; outcome: string | null }[],
  questions: readonly { askedById: string; askedAt: Date }[],
  now: Date,
): { chains: LeadChain[]; replies: LeadReply[] } => {
  const callsOf = groupBy(calls, (call) => call.personId);
  const askedOf = groupBy(questions, (question) => question.askedById);

  const chains = people.flatMap((person) => {
    const facts: ContactFacts = {
      createdAt: person.createdAt,
      calls: callsOf.get(person.id) ?? [],
      questionsAskedAt: (askedOf.get(person.id) ?? []).map((question) => question.askedAt),
      followUpAt: person.followUpAt,
      bookedAt: person.bookedAt,
    };
    return (['buyer', 'seller'] as const).flatMap((side): LeadChain[] => {
      const stage = side === 'buyer' ? person.buyerStage : person.sellerStage;
      return stage ? [{ personId: person.id, name: person.name, side, stage, lostReason: person.lostReason, facts }] : [];
    });
  });

  const replies = people.map((person): LeadReply => {
    const inbound = inboundAt(person);
    const fillFirstReplyAt = person.firstReplyAt === null && inbound ? firstReplyFromCalls(callsOf.get(person.id) ?? [], inbound, now) : null;
    const firstReplyAt = person.firstReplyAt ?? fillFirstReplyAt;
    return {
      personId: person.id,
      name: person.name,
      inbound,
      fillFirstReplyAt,
      speedRead: person.replySpeed,
      speed: replySpeed(inbound, firstReplyAt, now),
      firstReplyAt,
    };
  });
  return { chains, replies };
};
