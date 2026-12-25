import { describe, expect, it } from 'vitest';

import { responseEvidence } from 'src/command-center/crm/response';
import { isolate } from 'src/command-center/emit';
import { decisionText, reportText } from 'src/front-components/report-language';
import { postReport } from 'src/jobs/post-report';
import { toCard } from 'src/pulse/new-listings';

describe('Today and report language', () => {
  it.each(['بيع', '١٢/١٠ عقارات · Sale: بيع ← ١٢، EGP · طلب في القاهرة'])('preserves %s when switching back and forth', (name) => {
    const createdAt = '2026-04-03T08:00:00Z';
    const now = new Date(createdAt);
    const card = toCard({
      id: 'listing', name, createdAt, listedAt: null, status: 'AVAILABLE', dealType: 'SALE',
      askingPrice: null, property: { area: { name } }, sourcedBy: null, createdBy: null,
    }, null, now);
    const { rows } = postReport(
      [{ id: 'post', name, channel: 'FB_PAGE', postedAt: null }],
      [{ id: 'lead', sourcePostId: 'post', firstReplyAt: null, leadSource: null }],
      new Set(), new Set(),
    );
    const { responseLine } = responseEvidence({ firstMessageAt: createdAt }, [], now, '', name);
    const request = 'طلب في ' + isolate(name) + ' · العرض من بوست الصفحة · ' + isolate(name);
    for (const en of [false, true, false]) {
      expect(reportText('بيع', en)).toBe(en ? 'Sale' : 'بيع');
      expect(decisionText(request, en)).toBe(en
        ? 'Request in ' + isolate(name) + ' · Listing linked to the page post · ' + isolate(name)
        : request);
      const response = decisionText(responseLine, en);
      expect(response).toContain(isolate(name));
      if (en) expect(response).toContain('4/3/2026');
      else expect(response).toBe(responseLine);
      expect([card.name, card.area, rows[0].name]).toEqual([name, name, name]);
    }
  });
});
