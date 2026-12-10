import { describe, expect, it } from 'vitest';

import { dueText, moneyText } from 'src/decisions/display';
import { snoozeChoices } from 'src/decisions/snooze';

const NOW = new Date('2026-12-10T12:00:00');

describe('moneyText', () => {
  it('writes pounds with a comma, another currency by its code, and nothing for an unknown amount', () => {
    expect(moneyText({ amount: 1_200_000, currency: 'EGP' })).toBe('1,200,000 ج');
    expect(moneyText({ amount: 1_200_000, currency: null })).toBe('1,200,000 ج');
    expect(moneyText({ amount: 5000, currency: 'USD' })).toBe('5,000 USD');
    expect(moneyText({ amount: null, currency: 'EGP' })).toBeNull();
  });
});

describe('dueText', () => {
  it('says how late in Arabic day words, and النهارده for what is due today or later', () => {
    const daysAgo = (days: number, hours = 0) => new Date(NOW.getTime() - days * 86_400_000 - hours * 3_600_000).toISOString();

    expect(dueText(daysAgo(3), NOW)).toBe('متأخر ٣ أيام');
    expect(dueText(daysAgo(1), NOW)).toBe('متأخر يوم');
    expect(dueText(daysAgo(2), NOW)).toBe('متأخر يومين');
    expect(dueText(daysAgo(12), NOW)).toBe('متأخر ١٢ يوم');
    expect(dueText(daysAgo(0, 5), NOW)).toBe('النهارده');
    expect(dueText(new Date(NOW.getTime() + 3_600_000).toISOString(), NOW)).toBe('النهارده');
    expect(dueText(null, NOW)).toBeNull();
  });
});

describe('snoozeChoices', () => {
  it('offers an hour, tomorrow 09:00 and a week from tomorrow\'s morning, in local time', () => {
    const [hour, tomorrow, week] = snoozeChoices(NOW);

    expect(hour.label).toBe('ساعة');
    expect(hour.until.getTime() - NOW.getTime()).toBe(3_600_000);
    expect(tomorrow.label).toBe('بكرة الصبح');
    expect([tomorrow.until.getDate(), tomorrow.until.getHours(), tomorrow.until.getMinutes()]).toEqual([11, 9, 0]);
    expect(week.label).toBe('الأسبوع الجاي');
    expect([week.until.getDate(), week.until.getHours()]).toEqual([17, 9]);
  });
});
