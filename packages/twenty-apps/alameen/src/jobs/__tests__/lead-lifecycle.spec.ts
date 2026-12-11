import { describe, expect, it } from 'vitest';

import {
  anchorOf,
  CHAIN,
  chainStep,
  type ChainInput,
  type ContactFacts,
  firstReplyFromCalls,
  inboundAt,
  isPaused,
  lastContact,
  leadTaskId,
  leadTaskTitle,
  liveTaskIds,
  planLeads,
  REPLY_TRACKING_SINCE,
  replySpeed,
} from 'src/jobs/lead-lifecycle';

const DAY = 86_400_000;
const MIN = 60_000;
const T0 = new Date('2026-12-11T08:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

const facts = (over: Partial<ContactFacts> = {}): ContactFacts => ({ createdAt: T0, calls: [], questionsAskedAt: [], followUpAt: null, bookedAt: null, ...over });
const input = (over: Partial<ChainInput> = {}): ChainInput => ({
  personId: 'p1',
  side: 'buyer',
  stage: 'STARTED',
  lostReason: null,
  facts: facts(),
  tasks: {},
  ...over,
});

describe('contact and the period anchor', () => {
  it('counts answered and unrecorded calls and asked questions, never unanswered, wrong-number or future calls', () => {
    const now = at(10 * DAY);
    const f = facts({
      calls: [
        { calledAt: at(1 * DAY), outcome: 'INTERESTED' },
        { calledAt: at(2 * DAY), outcome: null },
        { calledAt: at(5 * DAY), outcome: 'NO_ANSWER' },
        { calledAt: at(6 * DAY), outcome: 'WRONG_NUMBER' },
        { calledAt: at(11 * DAY), outcome: 'INTERESTED' },
      ],
    });
    expect(lastContact(f, now)).toEqual(at(2 * DAY));
    expect(lastContact({ ...f, questionsAskedAt: [at(3 * DAY), at(12 * DAY)] }, now)).toEqual(at(3 * DAY));
    expect(lastContact(facts(), now)).toBeNull();
  });

  it('anchors on a follow-up or booked time once it has passed, and ignores one still ahead', () => {
    const now = at(10 * DAY);
    expect(anchorOf(facts(), now)).toEqual(T0);
    expect(anchorOf(facts({ followUpAt: at(4 * DAY), calls: [{ calledAt: at(3 * DAY), outcome: 'CALL_BACK' }] }), now)).toEqual(at(4 * DAY));
    expect(anchorOf(facts({ bookedAt: at(5 * DAY) }), now)).toEqual(at(5 * DAY));
    expect(anchorOf(facts({ followUpAt: at(11 * DAY), bookedAt: at(12 * DAY) }), now)).toEqual(T0);
  });

  it('pauses a lead with a plan in the future', () => {
    const now = at(DAY);
    expect(isPaused(facts(), now)).toBe(false);
    expect(isPaused(facts({ followUpAt: at(DAY + 1) }), now)).toBe(true);
    expect(isPaused(facts({ bookedAt: at(2 * DAY) }), now)).toBe(true);
    expect(isPaused(facts({ followUpAt: at(DAY) }), now)).toBe(false);
  });
});

describe('chainStep', () => {
  const rows = [
    ...Object.entries(CHAIN.buyer).map(([stage, rule]) => ['buyer', stage, rule] as const),
    ...Object.entries(CHAIN.seller).map(([stage, rule]) => ['seller', stage, rule] as const),
  ];

  it.each(rows)('%s %s: nudge at exactly its days, escalation and close each counted from the step before', (side, stage, rule) => {
    // A booked stage with no time asks for one; give it a past time so the row's own reason is used.
    const base = input({ side, stage, facts: facts(stage.endsWith('_BOOKED') ? { bookedAt: T0 } : {}) });
    expect(chainStep(base, at(rule!.nudge * DAY - 1))).toEqual({ kind: 'none' });
    expect(chainStep(base, at(rule!.nudge * DAY))).toEqual({ kind: 'step', step: 'nudge', anchor: T0, reason: rule!.reason, silentDays: rule!.nudge });

    const nudgedAt = at(rule!.nudge * DAY + 5 * MIN);
    const afterNudge = { ...base, tasks: { nudge: { createdAt: nudgedAt } } };
    expect(chainStep(afterNudge, new Date(nudgedAt.getTime() + rule!.escalate * DAY - 1))).toEqual({ kind: 'none' });
    expect(chainStep(afterNudge, new Date(nudgedAt.getTime() + rule!.escalate * DAY))).toMatchObject({ kind: 'step', step: 'escalation' });

    const escalatedAt = new Date(nudgedAt.getTime() + rule!.escalate * DAY);
    const afterEscalation = { ...base, tasks: { nudge: { createdAt: nudgedAt }, escalation: { createdAt: escalatedAt } } };
    expect(chainStep(afterEscalation, new Date(escalatedAt.getTime() + rule!.close * DAY - 1))).toEqual({ kind: 'none' });
    expect(chainStep(afterEscalation, new Date(escalatedAt.getTime() + rule!.close * DAY))).toMatchObject({ kind: 'step', step: 'close' });

    const closed = { ...afterEscalation, tasks: { ...afterEscalation.tasks, close: { createdAt: at(100 * DAY) } } };
    expect(chainStep(closed, at(400 * DAY))).toEqual({ kind: 'none' });
  });

  it('gives a lead found 60 days silent only the nudge, with its silent days', () => {
    expect(chainStep(input(), at(60 * DAY))).toEqual({ kind: 'step', step: 'nudge', anchor: T0, reason: 'quiet', silentDays: 60 });
  });

  it('escalates after a nudge someone trashed: the trashed task still counts as the step done', () => {
    // The job passes trashed tasks in like live ones (read WITH_DELETED).
    expect(chainStep(input({ tasks: { nudge: { createdAt: at(2 * DAY) } } }), at(5 * DAY))).toMatchObject({ step: 'escalation' });
  });

  it('has no chain for terminal stages, stages with no rule, SPAM or a plan in the future', () => {
    const late = at(90 * DAY);
    for (const [side, stage] of [['buyer', 'DEAL'], ['buyer', 'LOST'], ['seller', 'LISTED'], ['seller', 'LOST'], ['seller', 'CALL_BOOKED']] as const) {
      expect(chainStep(input({ side, stage }), late), `${side} ${stage}`).toEqual({ kind: 'none' });
      expect(liveTaskIds(input({ side, stage }), late)).toEqual([]);
    }
    expect(chainStep(input({ lostReason: 'SPAM' }), late)).toEqual({ kind: 'none' });
    expect(liveTaskIds(input({ lostReason: 'SPAM' }), late)).toEqual([]);
    expect(chainStep(input({ facts: facts({ followUpAt: at(91 * DAY) }) }), late)).toEqual({ kind: 'none' });
    expect(chainStep(input({ facts: facts({ bookedAt: at(91 * DAY) }) }), late)).toEqual({ kind: 'none' });
    expect(chainStep(input({ lostReason: 'WENT_SILENT' }), late)).toMatchObject({ step: 'nudge' });
  });

  it('names the reason: qualified with no call, a booked stage with no time, a seller stopped mid-intake', () => {
    expect(chainStep(input({ stage: 'QUALIFIED' }), at(DAY))).toMatchObject({ reason: 'noCallBooked' });
    expect(chainStep(input({ stage: 'CALL_BOOKED' }), at(DAY))).toMatchObject({ reason: 'noBookingTime' });
    expect(chainStep(input({ side: 'seller', stage: 'SHOOT_BOOKED' }), at(DAY))).toMatchObject({ reason: 'noBookingTime' });
    expect(chainStep(input({ stage: 'CALL_BOOKED', facts: facts({ bookedAt: at(DAY) }) }), at(2 * DAY))).toMatchObject({ reason: 'missedBooking', anchor: at(DAY) });
    expect(chainStep(input({ side: 'seller' }), at(2 * DAY))).toMatchObject({ reason: 'midIntake' });
  });

  it('keeps the chain going over unanswered calls and restarts it on a real contact', () => {
    const unanswered = facts({ calls: [{ calledAt: at(DAY), outcome: 'NO_ANSWER' }] });
    expect(chainStep(input({ facts: unanswered }), at(2 * DAY))).toMatchObject({ step: 'nudge', anchor: T0 });
    const answered = facts({ calls: [{ calledAt: at(DAY), outcome: 'INTERESTED' }] });
    expect(chainStep(input({ facts: answered }), at(2 * DAY))).toEqual({ kind: 'none' });
    expect(chainStep(input({ facts: answered }), at(3 * DAY))).toMatchObject({ step: 'nudge', anchor: at(DAY) });
  });
});

describe('task ids', () => {
  const p = { personId: 'p1', side: 'buyer' as const, stage: 'STARTED', anchor: T0 };

  it('is stable, and changes with the anchor, the stage, the side and the step', () => {
    const id = leadTaskId(p, 'nudge');
    expect(leadTaskId({ ...p }, 'nudge')).toBe(id);
    for (const other of [leadTaskId({ ...p, anchor: at(1) }, 'nudge'), leadTaskId({ ...p, stage: 'CALL' }, 'nudge'), leadTaskId({ ...p, side: 'seller' }, 'nudge'), leadTaskId(p, 'escalation')]) {
      expect(other).not.toBe(id);
    }
  });

  it('lists the live period\'s three ids, which move with a new contact', () => {
    const ids = liveTaskIds(input(), at(DAY));
    expect(ids).toEqual([leadTaskId(p, 'nudge'), leadTaskId(p, 'escalation'), leadTaskId(p, 'close')]);
    expect(liveTaskIds(input({ facts: facts({ calls: [{ calledAt: at(DAY), outcome: null }] }) }), at(DAY))[0]).not.toBe(ids[0]);
  });

  it('titles a task with its step and reason, and the name when there is one', () => {
    expect(leadTaskTitle('nudge', 'quiet', 'سمير (عينة)')).toBe('عميل ساكت · مفيش تواصل: سمير (عينة)');
    expect(leadTaskTitle('close', 'noCallBooked', ' ')).toBe('نقفله ضاع؟ · مؤهل ومفيش مكالمة محجوزة');
  });
});

describe('first reply', () => {
  const tracked = new Date(REPLY_TRACKING_SINCE.getTime() + DAY);

  it('holds the 5-minute promise at 5:00 exactly and breaks it at 5:01', () => {
    expect(replySpeed(T0, at(5 * MIN), at(DAY))).toBe('IN_5');
    expect(replySpeed(T0, at(5 * MIN + 1000), at(DAY))).toBe('LATE');
  });

  it('says no reply once 5 minutes pass with none, and nothing before that', () => {
    expect(replySpeed(T0, null, at(5 * MIN))).toBeNull();
    expect(replySpeed(T0, null, at(5 * MIN + 1))).toBe('NO_REPLY');
    expect(replySpeed(null, null, at(DAY))).toBeNull();
  });

  it('measures only inbound leads: not ones we started, not old ones with no message time', () => {
    expect(inboundAt({ createdAt: tracked, firstMessageAt: null, leadSource: 'DIRECT_OUTREACH' })).toBeNull();
    expect(inboundAt({ createdAt: tracked, firstMessageAt: T0, leadSource: 'DIRECT_OUTREACH' })).toBeNull();
    expect(inboundAt({ createdAt: tracked, firstMessageAt: null, leadSource: 'AD' })).toEqual(tracked);
    const old = new Date(REPLY_TRACKING_SINCE.getTime() - DAY);
    expect(inboundAt({ createdAt: old, firstMessageAt: null, leadSource: null })).toBeNull();
    expect(inboundAt({ createdAt: old, firstMessageAt: T0, leadSource: null })).toEqual(T0);
  });

  it('takes our first call of any outcome, never one after now, never before the message', () => {
    const calls = [{ calledAt: at(20 * MIN) }, { calledAt: at(3 * MIN) }, { calledAt: at(-MIN) }];
    expect(firstReplyFromCalls(calls, T0, at(DAY))).toEqual(T0);
    expect(firstReplyFromCalls(calls.slice(0, 2), T0, at(DAY))).toEqual(at(3 * MIN));
    expect(firstReplyFromCalls(calls.slice(0, 2), T0, at(10 * MIN))).toEqual(at(3 * MIN));
    expect(firstReplyFromCalls([{ calledAt: at(20 * MIN) }], T0, at(10 * MIN))).toBeNull();
    expect(firstReplyFromCalls([], T0, at(DAY))).toBeNull();
  });

  it('plans a fill only for an empty firstReplyAt, and derives the speed from the time that will be there', () => {
    const person = {
      id: 'p',
      name: 'سمير',
      createdAt: tracked,
      buyerStage: 'STARTED',
      sellerStage: 'CALL',
      lostReason: null,
      followUpAt: null,
      bookedAt: null,
      leadSource: 'AD',
      firstMessageAt: tracked,
      firstReplyAt: null,
      replySpeed: null,
    };
    const calls = [{ personId: 'p', calledAt: new Date(tracked.getTime() + 3 * MIN), outcome: 'NO_ANSWER' }];
    const now = new Date(tracked.getTime() + DAY);
    const { chains, replies } = planLeads([person, { ...person, id: 'q', firstReplyAt: new Date(tracked.getTime() + 20 * MIN) }], calls, [], now);

    expect(chains.map((c) => `${c.personId} ${c.side} ${c.stage}`)).toEqual(['p buyer STARTED', 'p seller CALL', 'q buyer STARTED', 'q seller CALL']);
    expect(replies[0]).toMatchObject({ fillFirstReplyAt: new Date(tracked.getTime() + 3 * MIN), speed: 'IN_5' });
    expect(replies[1]).toMatchObject({ fillFirstReplyAt: null, speed: 'LATE' });
  });
});
