import { expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { CRM_DECISIONS } from 'src/command-center/crm/decisions';
import { responseEvidence } from 'src/command-center/crm/response';

const now = new Date('2026-12-24T12:00:00Z');
const at = (minute: number) => new Date(now.getTime() + minute * 60000).toISOString();
const person = { id: 'p', firstMessageAt: at(-30), bookedAt: at(120), followUpAt: at(-2) };
const call = (minute: number, outcome: string | null) => ({ id: String(minute), personId: person.id, calledAt: at(minute), outcome });

it('measures from the recorded incoming message to the first observed exchange and retains a failed attempt', () => {
  const calls = [call(-45, 'BOOKED'), call(-26, 'NO_ANSWER'), call(-23, null), call(-20, 'WRONG_NUMBER'), call(-9, 'BOOKED'), call(-18, 'CALL_BACK')];
  const result = responseEvidence(person, calls, now, 'base', 'علي');
  expect(result.responseLine).toContain('مدة الرد 12 دقيقة');
  expect(result.responseLine).toContain('محاولة بدون رد');
  expect(result.responseLine).toContain('علي');
  for (const date of [person.firstMessageAt, at(-18), person.bookedAt, person.followUpAt]) {
    expect(result.responseLine).toContain(new Date(date).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }));
  }
  expect(responseEvidence(person, calls.reverse(), now, 'base').version).toBe(result.version);
  expect(responseEvidence(person, [...calls, call(-1, 'INTERESTED')], now, 'base').version).not.toBe(result.version);
});

it('keeps unknown history unknown and excludes future, unanswered and unrecorded outcomes', () => {
  const calls = [call(-3, null), call(-2, 'NO_ANSWER'), call(2, 'INTERESTED')];
  const empty = responseEvidence({}, calls, now, 'base');
  expect(empty.version).toBe('base');
  expect(empty.responseLine).toContain('الوارد غير معروف');
  expect(empty.responseLine).toContain('مسؤول المتابعة غير معروف');
  expect(empty.responseLine).not.toContain('مدة الرد');
  const pending = responseEvidence(person, calls, now, 'base');
  expect(pending.responseLine).toContain('أول رد مؤكد غير معروف');
  expect(pending.responseLine).toContain('من غير رد مؤكد بقاله 30 دقيقة');
});

it('refuses a stale reply, changed target or ambiguous reminder without logging contact or closing the task', async () => {
  const targets = [{ node: { targetPersonId: person.id } }];
  const calls: ReturnType<typeof call>[] = [];
  const task = { id: 't', createdAt: at(-30), updatedAt: at(-10), dueAt: at(-5), taskTargets: { edges: targets } };
  const api = {
    readAll: async (table: string) => table === 'tasks' ? [task] : [person],
    readWhereIn: async (table: string) => table === 'people' ? [person, { ...person, id: 'other' }] : table === 'calls' ? calls : [],
    createMany: vi.fn(),
    updateByValueIds: vi.fn(),
  } as unknown as Api;
  for (const spec of [CRM_DECISIONS['lead.nudge'], CRM_DECISIONS['followUp.due']]) {
    const [seen] = await spec.read(api, now);
    calls.push(call(-1, 'INTERESTED'));
    expect(await spec.approve!.run(api, seen.recordId, now, seen)).toBe(false);
    calls.pop();
  }
  const reminder = CRM_DECISIONS['lead.nudge'];
  const [seen] = await reminder.read(api, now);
  targets[0].node.targetPersonId = 'other';
  expect(await reminder.approve!.run(api, task.id, now, seen)).toBe(false);
  targets.push({ node: { targetPersonId: person.id } });
  const [ambiguous] = await reminder.read(api, now);
  expect(ambiguous.open.subject).toBe('task');
  expect(await reminder.approve!.run(api, task.id, now, ambiguous)).toBe(false);
  expect(api.createMany).not.toHaveBeenCalled();
  expect(api.updateByValueIds).not.toHaveBeenCalled();
});
