import { describe, expect, it } from 'vitest';

import { type DecisionItem, type DecisionSpec, type ModuleContract } from 'src/command-center/contract';
import { buyerDecisions, callsReason } from 'src/decisions/buyer-today';
import { crm } from 'src/command-center/modules/crm.module';
import { buildQueue, isHidden, type Mark, parseKey, type Source } from 'src/decisions/queue';

const NOW = new Date('2026-12-10T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const inHours = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();

const item = (recordId: string, over: Partial<DecisionItem> = {}): DecisionItem => ({
  recordId,
  version: `${recordId}-v1`,
  line: recordId,
  detail: null,
  money: { amount: null, currency: null },
  dueAt: null,
  open: { subject: 'person', id: recordId },
  ...over,
});
const spec = (urgency: number): DecisionSpec => ({
  label: 'نوع',
  urgency,
  access: { objects: [], fields: [], money: [] },
  read: async () => [],
  approve: { label: 'تمام', run: async () => true },
});
const source = (moduleId: string, type: string, urgency: number, items: DecisionItem[]): Source => ({
  module: { id: moduleId, label: `قسم ${moduleId}` },
  type,
  spec: spec(urgency),
  items,
});

describe('buildQueue', () => {
  it('merges two modules into one ranked list, by money and urgency', () => {
    // A fake second module: viewings, base urgency 4, small money, due today. The CRM's call is a big deal a week late.
    const calls = source('crm', 'call.due', 2, [item('call', { money: { amount: 3_000_000, currency: 'EGP' }, dueAt: daysAgo(7) })]);
    const matches = source('crm', 'match.new', 1.5, [item('match', { money: { amount: 500_000, currency: 'EGP' }, dueAt: daysAgo(1) })]);
    const viewings = source('viewings', 'viewing.today', 4, [item('viewing', { dueAt: daysAgo(0) })]);

    const { items, total } = buildQueue([matches, viewings, calls], [], NOW);

    expect(items.map((entry) => entry.key)).toEqual(['crm.call.due.call', 'viewings.viewing.today.viewing', 'crm.match.new.match']);
    expect(items.map((entry) => entry.module)).toEqual(['crm', 'viewings', 'crm']);
    expect(items[1]).toMatchObject({ moduleLabel: 'قسم viewings', type: 'viewing.today', label: 'نوع', approveLabel: 'تمام' });
    expect(total).toBe(3);
  });

  it('returns the top 50 and the total that is waiting', () => {
    const many = source('crm', 'match.new', 1.5, Array.from({ length: 60 }, (_, i) => item(`m${String(i).padStart(2, '0')}`)));
    const { items, total } = buildQueue([many], [], NOW);

    expect(items).toHaveLength(50);
    expect(total).toBe(60);
  });

  it('hides a snoozed item until its time and a skipped item until it changes', () => {
    const sources = [source('crm', 'followUp.due', 2, [item('a'), item('b'), item('c')])];
    const marks: Mark[] = [
      { name: 'crm.followUp.due.a', action: 'SNOOZED', until: inHours(2), version: 'a-v1' },
      { name: 'crm.followUp.due.b', action: 'SKIPPED', until: null, version: 'b-v1' },
    ];

    expect(buildQueue(sources, marks, NOW).items.map((entry) => entry.recordId)).toEqual(['c']);

    const later = new Date(NOW.getTime() + 3 * 3_600_000);
    const changed = [source('crm', 'followUp.due', 2, [item('a'), item('b', { version: 'b-v2' }), item('c')])];
    expect(buildQueue(changed, marks, later).items.map((entry) => entry.recordId)).toEqual(['a', 'b', 'c']);
  });
});

describe('isHidden', () => {
  const entry = { key: 'k', version: 'v1' };

  it('shows an item whose snooze has passed, even when it is the version it was snoozed at', () => {
    expect(isHidden(entry, { name: 'k', action: 'SNOOZED', until: daysAgo(1), version: 'v1' }, NOW)).toBe(false);
    expect(isHidden(entry, { name: 'k', action: 'SNOOZED', until: inHours(1), version: 'v1' }, NOW)).toBe(true);
  });

  it('holds a skip only for the version it saw', () => {
    expect(isHidden(entry, { name: 'k', action: 'SKIPPED', until: null, version: 'v1' }, NOW)).toBe(true);
    expect(isHidden(entry, { name: 'k', action: 'SKIPPED', until: null, version: 'v0' }, NOW)).toBe(false);
    expect(isHidden(entry, undefined, NOW)).toBe(false);
  });

  it('reads a skip whose version Twenty stored as null like an empty version', () => {
    expect(isHidden({ key: 'k', version: '' }, { name: 'k', action: 'SKIPPED', until: null, version: null }, NOW)).toBe(true);
    expect(isHidden({ key: 'k', version: 'v1' }, { name: 'k', action: 'SKIPPED', until: null, version: null }, NOW)).toBe(false);
  });
});

describe('parseKey', () => {
  it('finds the module and type of a key whose parts contain dots', () => {
    const found = parseKey([crm], 'crm.call.due.8c8a1f6e-0000-4000-8000-000000000001');

    expect(found?.type).toBe('call.due');
    expect(found?.recordId).toBe('8c8a1f6e-0000-4000-8000-000000000001');
    expect(parseKey([crm], 'crm.nothing.here.x')).toBeNull();
    expect(parseKey([crm], 'crm.call.due.')).toBeNull();
  });

  it('knows every decision type of every module by its own key', () => {
    const modules: readonly ModuleContract[] = [crm];
    for (const module of modules) {
      for (const type of Object.keys(module.decisions)) expect(parseKey(modules, `${module.id}.${type}.id1`)?.type).toBe(type);
    }
  });
});

describe('where the buyer appears today', () => {
  const person = { buyerStage: 'QUALIFIED', sellerStage: null, lostReason: null, followUpAt: null, bookedAt: null };
  it('keeps due-only calls, bookings and excluded leads distinct', () => {
    expect(callsReason(person, NOW)).toContain('مفيش متابعة');
    expect(callsReason({ ...person, followUpAt: daysAgo(1) }, NOW)).toBe('متابعة مستحقة');
    expect(callsReason({ ...person, followUpAt: inHours(24) }, NOW)).toContain('لسه');
    expect(callsReason({ ...person, bookedAt: inHours(2) }, NOW)).toBe('معاد النهارده');
    expect(callsReason({ ...person, sellerStage: 'LOST', followUpAt: daysAgo(1) }, NOW)).toContain('البائع');
    expect(callsReason({ ...person, lostReason: 'SPAM', bookedAt: inHours(2) }, NOW)).toContain('الإزعاج');
  });

  it('includes fee decisions only for owned, visible bookings even when skipped or snoozed', () => {
    const fee = source('crm', 'viewing.noFee', 2.5, ['mine', 'other'].map((id) => item(id, { open: { subject: 'viewing', id } })));
    const explain = (marks: Mark[], owned = ['mine']) => buyerDecisions([fee], marks, NOW, 'a', new Set(), new Set(owned));
    const mark: Mark = { name: 'crm.viewing.noFee.mine', action: 'SNOOZED', until: inHours(3), version: 'mine-v1' };
    expect(explain([])).toEqual([{ label: 'نوع', reason: 'ظاهر في القرارات', until: null }]);
    expect(explain([mark])).toEqual([{ label: 'نوع', reason: 'متأجل لحد', until: mark.until }]);
    expect(explain([{ ...mark, action: 'SKIPPED' }])[0].reason).toContain('اتخطّيته');
    expect(explain([mark], [])).toEqual([]);
  });

  it('reports only this buyer’s snooze, skip and rank using the same queue cut', () => {
    const due = source('crm', 'followUp.due', 2, [item('a'), item('b')]);
    const mark: Mark = { name: 'crm.followUp.due.a', action: 'SNOOZED', until: inHours(1), version: 'a-v1' };
    const explain = (marks: Mark[]) => buyerDecisions([due], marks, NOW, 'a', new Set(), new Set());
    expect(explain([mark])).toEqual([{ label: 'نوع', reason: 'متأجل لحد', until: mark.until }]);
    expect(explain([{ ...mark, action: 'SKIPPED' }])[0].reason).toContain('اتخطّيته');
    expect(explain([{ ...mark, until: daysAgo(1) }])[0].reason).toContain('ظاهر');
    const others = source('crm', 'other', 5, Array.from({ length: 50 }, (_, n) => item(String(n))));
    expect(buyerDecisions([due, others], [], NOW, 'a', new Set(), new Set())[0].reason).toContain('بعد أول');
  });
});

it('merges identical keys before the cut while retaining separate questions on the same customer', () => {
  const shared = { subject: 'person', id: 'a' } as const;
  const questions = source('posts', 'page.question', 2, [item('q1', { open: shared }), item('q2', { open: shared })]);
  const result = buildQueue([questions, questions], [], NOW, 2);
  expect(result.items.map((entry) => entry.recordId)).toEqual(['q1', 'q2']);
  expect(result.total).toBe(2);
  expect(buyerDecisions([questions, questions], [], NOW, 'a', new Set(), new Set())).toHaveLength(2);
});

it('wakes a deferred reminder on a new exchange but keeps unrelated snoozes until their deadline', () => {
  const due = source('crm', 'followUp.due', 2, [item('a')]);
  const mark: Mark = { name: 'crm.followUp.due.a', action: 'SNOOZED', until: inHours(2),
    version: JSON.stringify({ source: 'a-v1', at: NOW.toISOString(), note: 'طلب وقت تاني' }) };
  expect(buildQueue([due], [mark], NOW)).toMatchObject({ total: 0, history: [{ note: 'طلب وقت تاني' }] });
  due.items = [item('a', { version: 'a-v1|reply' })];
  expect(buildQueue([due], [mark], NOW).total).toBe(1);
  expect(buyerDecisions([due], [mark], NOW, 'a', new Set(), new Set())[0].reason).toContain('ظاهر');
  expect(isHidden({ key: 'vivia.listing.notReady.a', version: 'changed' }, mark, NOW)).toBe(true);
});

it('preserves old lead marks on upgrade until an exchange after the mark', () => {
  const key = 'crm.lead.nudge.task';
  const mark: Mark = { name: key, updatedAt: daysAgo(1), version: 'created', action: 'SNOOZED', until: inHours(1) };
  const entry = { key, version: 'created|updated|person|history' };
  expect(isHidden({ ...entry, latestExchangeAt: daysAgo(2) }, mark, NOW)).toBe(true);
  expect(isHidden({ ...entry, latestExchangeAt: NOW.toISOString() }, mark, NOW)).toBe(false);
});
