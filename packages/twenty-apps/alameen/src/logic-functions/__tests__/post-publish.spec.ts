import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { switchId } from 'src/command-center/jobs';
import postPublish from 'src/logic-functions/post-publish.logic-function';

// #85's done-when: with النشر التلقائي off, a publish click never reaches Facebook and the post goes back to a draft.
// One post the click moved to PUBLISHING, the switch row, and every post write.
const twenty = vi.hoisted(() => ({ autoPostingOff: true, post: { id: 'post-1', status: 'PUBLISHING' } as Record<string, unknown>, writes: [] as string[] }));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string) => (plural === 'opsSwitches' ? [{ id: switchId('posts', 'autoPosting'), off: twenty.autoPostingOff }] : []),
    readWhereIn: async (plural: string) => (plural === 'posts' ? [{ postType: 'PHOTO', caption: 'كلام', ...twenty.post }] : []),
    createMany: async () => 1,
    gql: async (query: string, variables: { data?: Record<string, unknown> } = {}) => {
      if (query.includes('updatePosts')) {
        twenty.writes.push(query);
        if (query.includes('status: { eq: PUBLISHING }') && twenty.post.status === 'PUBLISHING') {
          Object.assign(twenty.post, variables.data);
          return { updatePosts: [{ id: 'post-1' }] };
        }
        return { updatePosts: [] };
      }
      return { updateJobRuns: [{ id: 'run', stopRequestedAt: null }] };
    },
    updateByValue: async () => 0,
  }),
}));

const updatedAt = '2026-12-29T01:00:00Z';
const click = { recordId: 'post-1', properties: { before: { status: 'DRAFT' }, after: { status: 'PUBLISHING', listingId: 'offer', updatedAt } } };
const run = (payload: object) => postPublish.config.handler(payload as Parameters<typeof postPublish.config.handler>[0]);

describe('post-publish with النشر التلقائي off', () => {
  const sent: string[] = [];
  beforeEach(() => {
    sent.length = 0;
    Object.assign(twenty, { autoPostingOff: true, post: { id: 'post-1', status: 'PUBLISHING', updatedAt, publishStartedAt: null }, writes: [] });
    vi.stubEnv('FB_PAGE_ID', '42');
    vi.stubEnv('FB_PAGE_TOKEN', 'tok');
    vi.stubEnv('FB_GRAPH_URL', 'http://graph.test');
    vi.stubGlobal('fetch', async (input: string | URL) => {
      sent.push(String(input));
      return new Response(JSON.stringify({ id: '42_1' }));
    });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('never sends the post to Facebook and puts it back to a draft with why', async () => {
    expect(await run(click)).toEqual({ paused: 'posts.autoPosting' });
    expect(sent).toEqual([]);
    expect(twenty.post).toMatchObject({ status: 'DRAFT', publishStartedAt: null, publishError: expect.stringContaining('النشر التلقائي موقوف') });
  });

  it('leaves a post alone on a status change that is not a publish', async () => {
    twenty.post = { id: 'post-1', status: 'PUBLISHED' };
    expect(await run({ recordId: 'post-1', properties: { before: { status: 'PUBLISHING' }, after: { status: 'PUBLISHED' } } })).toEqual({ paused: 'posts.autoPosting' });
    expect(twenty.writes).toEqual([]);
  });

  it('does not treat a detached queued offer as a standalone market note', async () => {
    twenty.autoPostingOff = false;
    Object.assign(twenty.post, { postType: 'TEXT', listingId: null, listing: null });
    await run(click);
    expect(sent).toEqual([]);
    expect(twenty.post.status).toBe('DRAFT');
  });

  it('claims and sends the post once the switch is back on', async () => {
    twenty.autoPostingOff = false;
    await run(click);
    expect(twenty.writes.some((query) => query.includes('publishStartedAt: { is: NULL }'))).toBe(true);
  });
});
