import { describe, expect, it } from 'vitest';

import { postReport, type ReportLead, type ReportPost, SHOWN_POSTS } from 'src/jobs/post-report';

const post = (id: string, extra: Partial<ReportPost> = {}): ReportPost => ({ id, name: `بوست ${id}`, channel: 'FB_PAGE', postedAt: '2026-12-01T10:00:00Z', ...extra });
const lead = (id: string, sourcePostId: string | null, extra: Partial<ReportLead> = {}): ReportLead => ({
  id,
  sourcePostId,
  firstReplyAt: null,
  leadSource: 'POST',
  ...extra,
});
const none = new Set<string>();

describe('postReport', () => {
  it('counts each post’s leads, replies, viewings and deals as people', () => {
    const leads = [
      lead('a', 'p1', { firstReplyAt: '2026-12-02T10:00:00Z' }),
      lead('b', 'p1', { firstReplyAt: '2026-12-02T11:00:00Z' }),
      lead('c', 'p1'),
      lead('d', 'p2'),
    ];
    const report = postReport([post('p1'), post('p2')], leads, new Set(['a', 'b']), new Set(['a']));
    expect(report.rows.map(({ postId, leads: n, replied, viewings, deals }) => [postId, n, replied, viewings, deals])).toEqual([
      ['p1', 3, 2, 2, 1],
      ['p2', 1, 0, 0, 0],
    ]);
    expect(report.total).toEqual({ leads: 4, replied: 2, viewings: 2, deals: 1 });
    expect(report.hidden).toBe(0);
  });

  it('leaves out posts no lead came from, and leads of a post it was not given', () => {
    const report = postReport([post('p1'), post('quiet')], [lead('a', 'p1'), lead('b', 'gone'), lead('c', null)], none, none);
    expect(report.rows.map((row) => row.postId)).toEqual(['p1']);
    expect(report.total.leads).toBe(1);
  });

  it('puts posts that made deals first, then viewings, then leads, then the newest', () => {
    const posts = [post('many'), post('viewed'), post('deal'), post('newer', { postedAt: '2026-12-09T00:00:00Z' })];
    const leads = [lead('m1', 'many'), lead('m2', 'many'), lead('m3', 'many'), lead('v1', 'viewed'), lead('d1', 'deal'), lead('n1', 'newer')];
    const report = postReport(posts, leads, new Set(['v1']), new Set(['d1']));
    expect(report.rows.map((row) => row.postId)).toEqual(['deal', 'viewed', 'many', 'newer']);
  });

  it('marks a post as an ad when one of its leads came from an ad', () => {
    const report = postReport([post('p1'), post('p2')], [lead('a', 'p1', { leadSource: 'AD' }), lead('b', 'p1'), lead('c', 'p2')], none, none);
    expect(Object.fromEntries(report.rows.map((row) => [row.postId, row.ad]))).toEqual({ p1: true, p2: false });
  });

  it('names the channel in Arabic and a post with no name', () => {
    const [row] = postReport([post('p1', { name: '  ', channel: 'INSTAGRAM' })], [lead('a', 'p1')], none, none).rows;
    expect(row).toMatchObject({ name: 'منشور من غير اسم', channelLabel: 'إنستجرام' });
  });

  it(`shows the best ${SHOWN_POSTS} posts and counts the rest, while the total covers every post`, () => {
    const posts = Array.from({ length: SHOWN_POSTS + 3 }, (_, index) => post(`p${index}`));
    const leads = posts.map((p) => lead(`lead-${p.id}`, p.id));
    const report = postReport(posts, leads, none, none);
    expect(report.rows).toHaveLength(SHOWN_POSTS);
    expect(report.hidden).toBe(3);
    expect(report.total.leads).toBe(SHOWN_POSTS + 3);
  });
});
