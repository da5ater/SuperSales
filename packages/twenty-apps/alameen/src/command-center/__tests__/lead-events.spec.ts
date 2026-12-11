import { describe, expect, it } from 'vitest';

import { firstReplies, leadsReminded } from 'src/command-center/crm/lead-events';
import { crmEvent } from 'src/command-center/registry';

const ANCHOR = new Date('2026-12-01T08:00:00.000Z');
const AT = new Date('2026-12-03T06:15:00.000Z');
const row = (over: object = {}) => ({
  personId: 'p1',
  name: 'سمير (عينة)',
  side: 'buyer' as const,
  stage: 'STARTED',
  step: 'nudge' as const,
  reason: 'quiet' as const,
  anchor: ANCHOR,
  silentDays: 2,
  at: AT,
  ...over,
});

describe('lead events', () => {
  it('says each step in its own words, about the person', () => {
    const [nudge, escalation, close, seller] = leadsReminded([
      row(),
      row({ step: 'escalation', silentDays: 5 }),
      row({ step: 'close', silentDays: 12 }),
      row({ side: 'seller', reason: 'midIntake' }),
    ]);
    expect(nudge.name).toBe('مشتري ساكت من 2 يوم (مفيش تواصل): ⁨سمير (عينة)⁩');
    expect(escalation.name).toBe('لسه ساكت من 5 يوم (مفيش تواصل): ⁨سمير (عينة)⁩');
    expect(close.name).toBe('ساكت من 12 يوم: نقفله ضاع؟: ⁨سمير (عينة)⁩');
    expect(seller.name).toBe('بايع ساكت من 2 يوم (بايع وقف في النص): ⁨سمير (عينة)⁩');
    expect(nudge).toMatchObject({ eventType: 'crm.lead.reminded', subjectObject: 'person', subjectId: 'p1', personId: 'p1', occurredAt: AT.toISOString(), actorId: null });
  });

  it('keys a reminder on the period and step, so a rerun builds the same row and a new period a new one', () => {
    const [first] = leadsReminded([row()]);
    expect(leadsReminded([row({ silentDays: 3, at: new Date() })])[0].id).toBe(first.id);
    for (const other of [row({ step: 'escalation' }), row({ stage: 'QUALIFIED' }), row({ side: 'seller' }), row({ anchor: AT })]) {
      expect(leadsReminded([other])[0].id).not.toBe(first.id);
    }
  });

  it('reports a person\'s first reply once ever, kept or late', () => {
    const [kept] = firstReplies([{ personId: 'p1', name: 'سمير', at: AT, minutes: 3, kept: true }]);
    const [late] = firstReplies([{ personId: 'p1', name: 'سمير', at: new Date(), minutes: 20, kept: false }]);
    expect(kept.name).toBe('اترد عليه في 3 دقيقة: ⁨سمير⁩');
    expect(late.name).toBe('اترد عليه متأخر: بعد 20 دقيقة: ⁨سمير⁩');
    expect(late.id).toBe(kept.id);
  });

  it('refuses a payload whose version is not the declared one', () => {
    expect(() =>
      crmEvent('lead.first_reply', { subjectId: 'p1', occurredAt: AT, payload: { v: 2 as 1, name: '', minutes: 1, kept: true } }),
    ).toThrow('payload v2, declared v1');
  });
});
