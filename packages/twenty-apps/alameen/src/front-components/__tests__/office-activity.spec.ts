import { describe, expect, it } from 'vitest';

import { checkStatus, personRole } from 'src/front-components/office-activity';

describe('office activity', () => {
  it('distinguishes an empty result from an unfinished count in English', () => {
    const english = (_source: string, translation: string) => translation;
    expect(checkStatus({ state: 'checked', count: null }, english)).toBe('No posts found in the past 365 days');
    expect(checkStatus({ state: 'pending', count: null }, english)).toBe('Posts have not been counted yet');
    expect(personRole({ brokerStatus: 'NOT_BROKER', brokerLikelihood: 'HIGH' }, english)).toBe('Recorded role: Not a broker · Broker likelihood: High');
  });

  it('only reports a checked empty window after a successful run', () => {
    expect(checkStatus({ state: 'checked', count: null })).toContain('ملقيناش منشورات');
    expect(checkStatus({ state: 'checked', count: 1 })).toBe('الحساب محدّث');
    expect(checkStatus({ state: 'pending', count: null })).toContain('لسه ما حسبناش');
    expect(checkStatus({ state: 'running', count: null })).toContain('بنحسب');
    expect(checkStatus({ state: 'failed', count: 2 })).toContain('ما كملتش');
    expect(checkStatus({ state: 'stale', count: 2 })).toContain('محتاج تحديث');
    expect(checkStatus({ state: 'restricted', count: null })).toContain('بصلاحياتك');
  });

  it('keeps an unassigned role and a human decision independent of the estimate', () => {
    expect(personRole({ brokerStatus: null, brokerLikelihood: 'LOW' })).toBe('الصفة المسجّلة: لسه محدش حدّدها · احتمال إنه سمسار: ضعيف');
    expect(personRole({ brokerStatus: 'NOT_BROKER', brokerLikelihood: 'HIGH' })).toBe('الصفة المسجّلة: مش سمسار · احتمال إنه سمسار: عالي');
  });
});
