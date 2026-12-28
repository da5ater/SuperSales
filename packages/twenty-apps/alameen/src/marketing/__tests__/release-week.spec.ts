import { expect, it } from 'vitest';

import type { Release } from 'src/marketing/release-contract';
import { releaseWeeks } from 'src/marketing/release-week';

const post = (cairo: string): Release => ({
  id: cairo, cairo, channel: 'FACEBOOK_PAGE', format: 'REEL', account: 'Page A',
  copy: 'بيع شقة وسط البلد', photoId: null, url: null, status: 'REVIEW', version: '',
});

it('groups the planned Cairo wall times Saturday to Friday, independently of the device timezone', () => {
  const friday = post('2027-01-01T23:59');
  const saturday = post('2027-01-02T00:00');
  const thursday = post('2026-12-31T12:00');
  const schedule = [friday, saturday, thursday];
  expect(releaseWeeks(schedule)).toEqual([
    ['2026-12-26', [thursday, friday]],
    ['2027-01-02', [saturday]],
  ]);
  expect(schedule).toEqual([friday, saturday, thursday]);
});
