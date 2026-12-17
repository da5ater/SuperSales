import { describe, expect, it, vi } from 'vitest';

import { type OpsEventRow } from 'src/command-center/emit';
import { type IntakeEvent, type RealtorIntake } from 'src/realtor-line/intake';
import { cairoClock, isQuiet, type NudgeEvent, planNudge } from 'src/realtor-line/nudge';
import { sendNudges } from 'src/realtor-line/nudge-run';

const AREA = 'a1a00000-0000-4000-8000-0000000b1805';
const AREAS = [{ id: AREA, name: 'المنشية', medianPerM2: 14_000 }];
const HOUR = 3_600_000;
// 13:00 in Cairo (UTC+2 in December).
const NOON = new Date('2026-12-16T11:00:00Z');
const at = (base: Date, hours: number) => new Date(base.getTime() + hours * HOUR);

const intakeEvent = (when: Date, payload: Partial<RealtorIntake> & { messageId: string }): IntakeEvent => ({
  occurredAt: when.toISOString(),
  payload: { v: 1, draftId: 'm1', step: 'facts', delta: {}, ...payload },
});
// A flat opened at `when` with its type, deal and area: the next question is the price.
const opened = (when: Date) => [
  intakeEvent(when, { messageId: 'm1', step: 'opened', delta: { propertyType: 'APARTMENT', dealType: 'SALE', areaId: AREA, sizeM2: 120 } }),
];
const nudge = (when: Date, nth = 1, day = cairoClock(when).day): NudgeEvent => ({
  occurredAt: when.toISOString(),
  payload: { v: 1, draftId: 'm1', ask: 'price', day, nth },
});

describe('planNudge', () => {
  it('asks the next missing fact in #44 order once he has been quiet two hours', () => {
    const plan = planNudge(opened(at(NOON, -3)), [], [], AREAS, NOON);
    expect(plan).toEqual({
      kind: 'send',
      payload: { v: 1, draftId: 'm1', ask: 'price', day: '2026-12-16', nth: 1 },
      text: 'العرض اللي بتضيفه (شقة · المنشية · 120 م²) لسه ناقص.\nفاضل: السعر المطلوب كام؟\nولو مش عايزه ابعت "الغي".',
    });
  });

  it('waits two hours after his last message', () => {
    expect(planNudge(opened(at(NOON, -1.5)), [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'recent' });
  });

  it('sends nothing for no draft, a published one or a cancelled one', () => {
    expect(planNudge([], [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'noDraft' });
    const cancelled = [...opened(at(NOON, -4)), intakeEvent(at(NOON, -3), { messageId: 'm2', step: 'cancelled' })];
    expect(planNudge(cancelled, [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'noDraft' });
    const published = [...opened(at(NOON, -4)), intakeEvent(at(NOON, -3), { messageId: 'm2', step: 'published', listingId: 'l1' })];
    expect(planNudge(published, [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'noDraft' });
  });

  it('sends nothing from 22:00 until 09:00 Cairo time', () => {
    // 22:00 and 08:59 Cairo; 09:00 is open again.
    expect(isQuiet(new Date('2026-12-16T20:00:00Z'))).toBe(true);
    expect(isQuiet(new Date('2026-12-16T06:59:00Z'))).toBe(true);
    expect(isQuiet(new Date('2026-12-16T07:00:00Z'))).toBe(false);
    expect(isQuiet(new Date('2026-12-16T19:59:00Z'))).toBe(false);
    const late = new Date('2026-12-16T20:30:00Z');
    expect(planNudge(opened(at(late, -3)), [], [], AREAS, late)).toEqual({ kind: 'skip', reason: 'quiet' });
  });

  it('nudges once per silence: a second run before he answers sends nothing', () => {
    const events = opened(at(NOON, -5));
    expect(planNudge(events, [nudge(at(NOON, -2))], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'nudged' });
  });

  it('nudges again after he answers and goes quiet again, at most twice a Cairo day', () => {
    const morning = at(NOON, -3);
    const events = [...opened(at(NOON, -6)), intakeEvent(at(NOON, -2.5), { messageId: 'm2', delta: { price: 2_000_000 } })];
    const second = planNudge(events, [nudge(morning)], [], AREAS, NOON);
    expect(second).toMatchObject({ kind: 'send', payload: { ask: 'rooms', nth: 2 } });
    const third = [...events, intakeEvent(at(NOON, 0.5), { messageId: 'm3', delta: { rooms: 3 } })];
    expect(planNudge(third, [nudge(morning), nudge(NOON, 2)], [], AREAS, at(NOON, 3))).toEqual({ kind: 'skip', reason: 'cap' });
    // The next Cairo day counts from one again.
    const tomorrow = new Date('2026-12-17T08:00:00Z');
    const next = [...third, intakeEvent(at(tomorrow, -2.5), { messageId: 'm4', delta: { floor: 2 } })];
    expect(planNudge(next, [nudge(morning), nudge(NOON, 2)], [], AREAS, tomorrow)).toMatchObject({ kind: 'send', payload: { ask: 'finishing', day: '2026-12-17', nth: 1 } });
  });

  it('counts the day in Cairo time, not UTC', () => {
    // 23:30 UTC on the 16th is 01:30 on the 17th in Cairo.
    expect(cairoClock(new Date('2026-12-16T23:30:00Z'))).toEqual({ day: '2026-12-17', hour: 1 });
  });

  it('stops once WhatsApp\'s 24 h window is about to close', () => {
    expect(planNudge(opened(at(NOON, -23.9)), [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'window' });
    expect(planNudge(opened(at(NOON, -23.5)), [], [], AREAS, NOON)).toMatchObject({ kind: 'send' });
  });

  it('asks "same one?" again for a draft waiting on it, and "تمام" for a card', () => {
    const dup = [...opened(at(NOON, -4)), intakeEvent(at(NOON, -3), { messageId: 'm2', step: 'dupAsked', listingId: 'l9' })];
    const asked = planNudge(dup, [], [], AREAS, NOON);
    expect(asked).toMatchObject({ kind: 'send', payload: { ask: 'dupe' } });
    expect(asked.kind === 'send' && asked.text).toContain('شبه عرض عندنا، ولسه مستني ردك: هو نفس العرض؟');
    const card = [...opened(at(NOON, -4)), intakeEvent(at(NOON, -3), { messageId: 'm2', step: 'summarized', shownKey: 'k' })];
    const confirm = planNudge(card, [], [], AREAS, NOON);
    expect(confirm).toMatchObject({ kind: 'send', payload: { ask: 'confirm' } });
    expect(confirm.kind === 'send' && confirm.text).toContain('لسه مستني منك "تمام"');
  });

  it('counts a question he asked with the draft open as talking to the line, not silence', () => {
    expect(planNudge(opened(at(NOON, -5)), [], [at(NOON, -0.2).toISOString()], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'recent' });
    // A question after the clock is not seen.
    expect(planNudge(opened(at(NOON, -5)), [], [at(NOON, 1).toISOString()], AREAS, NOON)).toMatchObject({ kind: 'send' });
  });

  it('asks nothing for a draft with every fact in that has not reached its card', () => {
    const full = { propertyType: 'APARTMENT', dealType: 'SALE', areaId: AREA, sizeM2: 120, price: 2_000_000, rooms: 3, floor: 2, finishing: 'LUX', papers: 'LICENSED', ownerPhone: '+201099990084' } as const;
    const events = [intakeEvent(at(NOON, -3), { messageId: 'm1', step: 'opened', delta: full })];
    expect(planNudge(events, [], [], AREAS, NOON)).toEqual({ kind: 'skip', reason: 'noDraft' });
  });

  it('reads the line as it was at its clock: later events are not seen', () => {
    const events = [...opened(at(NOON, -4)), intakeEvent(at(NOON, 1), { messageId: 'm2', step: 'cancelled' })];
    expect(planNudge(events, [nudge(at(NOON, 2))], [], AREAS, NOON)).toMatchObject({ kind: 'send', payload: { nth: 1 } });
  });

  it('never puts the owner\'s name or phone in a nudge', () => {
    const events = [intakeEvent(at(NOON, -3), { messageId: 'm1', step: 'opened', delta: { propertyType: 'APARTMENT', ownerName: 'مالك سري', ownerPhone: '+201099990084' } })];
    const plan = planNudge(events, [], [], AREAS, NOON);
    expect(plan.kind === 'send' && plan.text).not.toMatch(/سري|1099990084|0084/);
  });
});

describe('sendNudges', () => {
  const ALI = 'a1a00000-0000-4000-8000-0000000b1801';
  const GONE = 'a1a00000-0000-4000-8000-0000000b1802';
  const ENV = { WA_REALTOR_PHONE_NUMBER_ID: '555', WA_ACCESS_TOKEN: 'secret-token', WA_GRAPH_URL: 'http://127.0.0.1:9' };
  const phones = (digits: string) => ({ primaryPhoneNumber: digits, primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG', additionalPhones: [] as { number: string; callingCode: string; countryCode: string }[] });

  const setup = (people = [
    { id: ALI, brokerStatus: 'OUR_REALTOR', phones: phones('1099990081'), name: { firstName: 'وسيط', lastName: 'أ' } },
    { id: GONE, brokerStatus: null, phones: phones('1099990082'), name: { firstName: 'وسيط', lastName: 'ب' } },
  ]) => {
    const events: Record<string, unknown>[] = [
      ...opened(at(NOON, -3)).map((event) => ({ ...event, subjectId: ALI, eventType: 'realtor.intake' })),
      ...opened(at(NOON, -3)).map((event) => ({ ...event, subjectId: GONE, eventType: 'realtor.intake' })),
    ];
    const rows: OpsEventRow[] = [];
    const api = {
      readAll: vi.fn(async (plural: string) => {
        if (plural === 'people') return people.filter((person) => person.brokerStatus === 'OUR_REALTOR');
        return plural === 'opsEvents' ? events : plural === 'areas' ? [{ id: AREA, name: 'المنشية', medianPricePerM2: null }] : [];
      }) as never,
      readWhereIn: vi.fn(async (_plural: string, _fields: string, _field: string, values: readonly string[], extra = '') => {
        const type = extra.match(/eventType: \{ eq: "([\w.]+)" \}/)?.[1];
        return [...events, ...rows.map((row) => ({ ...row, occurredAt: row.occurredAt }))].filter((event) => values.includes(event.subjectId as string) && event.eventType === type);
      }) as never,
    };
    const sent: { to: string; body: string }[] = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      sent.push({ to: body.to, body: body.text.body });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const record = vi.fn(async (row: OpsEventRow) => {
      if (rows.some((had) => had.id === row.id)) return 0;
      rows.push(row);
      return 1;
    });
    return { deps: { api, record, fetch: fetchImpl, env: ENV, now: NOON }, rows, sent, events };
  };

  it('nudges our realtor on his own number, records it first, and skips one taken off the list', async () => {
    const { deps, rows, sent } = setup();
    const summary = await sendNudges(deps);
    expect(summary).toMatchObject({ sent: 1, failed: 0, skipped: { notOurs: 1 } });
    expect(sent).toEqual([{ to: '201099990081', body: expect.stringContaining('فاضل: السعر المطلوب كام؟') }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ eventType: 'realtor.nudged', subjectId: ALI, payload: { ask: 'price', day: '2026-12-16', nth: 1 } });
  });

  it('nudges him on the number he wrote from, not his primary phone', async () => {
    const { deps, sent, events } = setup([
      { id: ALI, brokerStatus: 'OUR_REALTOR', phones: { ...phones('0473123456'), additionalPhones: [{ number: '1099990081', callingCode: '+20', countryCode: 'EG' }] }, name: { firstName: 'وسيط', lastName: 'أ' } },
    ]);
    (events[0].payload as RealtorIntake).wa = '201099990081';
    await sendNudges(deps);
    expect(sent.map((message) => message.to)).toEqual(['201099990081']);
  });

  it('nudges no one on a number two realtors share, as the line answers no one there', async () => {
    const shared = phones('1099990081');
    const { deps, sent } = setup([
      { id: ALI, brokerStatus: 'OUR_REALTOR', phones: shared, name: { firstName: 'وسيط', lastName: 'أ' } },
      { id: GONE, brokerStatus: 'OUR_REALTOR', phones: shared, name: { firstName: 'وسيط', lastName: 'ب' } },
    ]);
    expect(await sendNudges(deps)).toMatchObject({ sent: 0, skipped: { noPhone: 2 } });
    expect(sent).toEqual([]);
  });

  it('waits when he asked the line a question a moment ago', async () => {
    const { deps, sent, events } = setup();
    events.push({ subjectId: ALI, eventType: 'realtor.asked', occurredAt: at(NOON, -0.1).toISOString(), payload: {} });
    expect(await sendNudges(deps)).toMatchObject({ sent: 0, skipped: { recent: 1 } });
    expect(sent).toEqual([]);
  });

  it('goes on to the next realtor when one write fails', async () => {
    const { deps, sent } = setup([
      { id: ALI, brokerStatus: 'OUR_REALTOR', phones: phones('1099990081'), name: { firstName: 'وسيط', lastName: 'أ' } },
      { id: GONE, brokerStatus: 'OUR_REALTOR', phones: phones('1099990082'), name: { firstName: 'وسيط', lastName: 'ب' } },
    ]);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const record = vi.fn(async (row: OpsEventRow) => {
      if (row.subjectId === ALI) throw new Error('API down');
      return 1;
    });
    expect(await sendNudges({ ...deps, record })).toMatchObject({ sent: 1, failed: 1 });
    expect(sent.map((message) => message.to)).toEqual(['201099990082']);
    error.mockRestore();
  });

  it('a second run, or two at once, sends it once', async () => {
    const { deps, sent } = setup();
    await Promise.all([sendNudges(deps), sendNudges(deps)]);
    await sendNudges(deps);
    expect(sent).toHaveLength(1);
  });

  it('reads and sends nothing when the line is not set up or in quiet hours', async () => {
    const { deps, sent } = setup();
    expect(await sendNudges({ ...deps, env: {} })).toMatchObject({ off: 'notSetUp' });
    expect(await sendNudges({ ...deps, now: new Date('2026-12-16T21:00:00Z') })).toMatchObject({ off: 'quiet' });
    expect(deps.api.readAll).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('counts a send that fails and goes on', async () => {
    const { deps } = setup();
    const failing = vi.fn(async () => new Response('{}', { status: 500 })) as unknown as typeof fetch;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendNudges({ ...deps, fetch: failing })).toMatchObject({ sent: 0, failed: 1 });
    expect(error.mock.calls[0][0]).not.toContain('secret-token');
    error.mockRestore();
  });
});
