import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { GROUPS_DECISIONS } from 'src/command-center/groups/decisions';
import { groupId, groupPostId, parseIngest, runIngest } from 'src/groups/ingest';
import { rulesSorter } from 'src/groups/rules';
import { runGroupSort } from 'src/groups/sort-run';
import { uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';

const NOW = new Date('2026-12-13T10:00:00Z');
const ARMY = 'a1a00000-0000-4000-8000-000001000002';
const GROUP_URL = 'https://www.facebook.com/groups/desouk-akarat';

// A Twenty that keeps created rows per plural, refuses a create that repeats an id (whole, as Twenty does), and
// records every update.
const twenty = (seed: Record<string, Record<string, unknown>[]> = {}) => {
  const tables = new Map<string, Map<string, Record<string, unknown>>>();
  const table = (plural: string) => {
    const key = plural[0].toLowerCase() + plural.slice(1);
    if (!tables.has(key)) tables.set(key, new Map((seed[key] ?? []).map((row) => [row.id as string, row])));
    return tables.get(key)!;
  };
  const updates: { plural: string; id: string; data: Record<string, unknown> }[] = [];
  const api = {
    calls: () => 0,
    gql: vi.fn(async () => ({ groupPosts: { edges: [...table('groupPosts').values()].filter((p) => !p.label).map((node) => ({ node })) } })),
    readAll: vi.fn(async (plural: string) => [...table(plural).values()]),
    readWhereIn: vi.fn(async (plural: string, _fields: string, _field: string, ids: readonly string[]) => ids.filter((id) => table(plural).has(id)).map((id) => ({ id }))),
    createMany: vi.fn(async (_singular: string, plural: string, rows: readonly Record<string, unknown>[]) => {
      if (rows.some((row) => table(plural).has(row.id as string))) throw new Error('A duplicate entry was detected');
      for (const row of rows) table(plural).set(row.id as string, row);
      return rows.length;
    }),
    updateByValue: vi.fn(async (_s: string, plural: string, changes: readonly { id: string; value: Record<string, unknown> }[], data: (v: Record<string, unknown>) => Record<string, unknown>) => {
      for (const { id, value } of changes) {
        updates.push({ plural, id, data: data(value) });
        Object.assign(table(plural).get(id) ?? {}, data(value));
      }
      return changes.length;
    }),
  };
  return { api: api as unknown as ReturnType<typeof createApi>, table, updates };
};

const body = (posts: { postId: string; text: string }[]) => ({ group: { link: 'facebook.com/groups/desouk-akarat/?ref=share', name: 'عقارات دسوق' }, posts });

describe('POST /s/group-posts', () => {
  it('refuses a body that is not group posts, before any query', () => {
    expect(parseIngest({}, NOW)).toEqual({ error: 'group must be { link, name? }' });
    expect(parseIngest({ group: { link: 'x y' }, posts: [] }, NOW)).toHaveProperty('error');
    expect(parseIngest({ group: { link: GROUP_URL }, posts: [{ postId: '1 OR 1=1', text: 'x' }] }, NOW)).toHaveProperty('error');
  });

  it('makes the group once and each post once: the same body twice creates nothing the second time', async () => {
    const { api, table } = twenty();
    const posts = [
      { postId: '9001', text: 'مطلوب أرض في شارع الجيش بـ ٥ مليون' },
      { postId: '9002', text: 'صباح الخير' },
      { postId: '9001', text: 'مطلوب أرض في شارع الجيش بـ ٥ مليون' },
    ];
    expect(await runIngest(api, body(posts), NOW)).toEqual({ created: 2, skipped: 0 });
    expect(await runIngest(api, body(posts), NOW)).toEqual({ created: 0, skipped: 2 });

    expect([...table('groups').values()]).toEqual([{ id: groupId(GROUP_URL), name: 'عقارات دسوق', url: { primaryLinkUrl: GROUP_URL } }]);
    const post = table('groupPosts').get(groupPostId('9001'))!;
    expect(post).toMatchObject({ postId: '9001', groupId: groupId(GROUP_URL), postedAt: NOW.toISOString() });
    expect(post).not.toHaveProperty('authorLink');
  });
});

describe('group-sort', () => {
  const setup = (replyMode = 'DM_ONLY') => {
    const group = { name: 'عقارات دسوق', url: { primaryLinkUrl: GROUP_URL }, replyMode };
    const post = (postId: string, text: string) => ({ id: groupPostId(postId), postId, text, label: null, group });
    return twenty({
      groupPosts: [
        post('9001', 'مطلوب أرض في شارع الجيش بـ ٥ مليون كاش'),
        post('9002', 'حد يعرف رقم سمسار شاطر في دسوق؟'),
        post('9003', 'شقة للبيع ١٢٠ متر من المالك'),
        post('9004', 'صباح الخير يا جماعة'),
      ],
      areas: [{ id: ARMY, name: 'شارع الجيش - دسوق (عينة)' }],
      listings: [
        { id: 'l1', name: 'بيع أرض مباني (عينة)', status: 'AVAILABLE', dealType: 'SALE', askingPrice: { amountMicros: 3e12, currencyCode: 'EGP' }, ownerId: 'p1', property: { propertyType: 'BUILDING_LAND', areaId: ARMY, sizeM2: 300 } },
        { id: 'l2', name: 'أرض غالية', status: 'AVAILABLE', dealType: 'SALE', askingPrice: { amountMicros: 9e12, currencyCode: 'EGP' }, ownerId: 'p1', property: { propertyType: 'BUILDING_LAND', areaId: ARMY, sizeM2: 300 } },
      ],
      sightings: [],
    });
  };
  const run = (api: Api, env = { WHATSAPP_NUMBER: '01099990012' }) =>
    runGroupSort(api as unknown as ReturnType<typeof createApi>, { now: NOW, env, budgetMs: 60_000 }, (_env, areas) => rulesSorter(areas));

  it('turns the land request into a wish with no buyer, its area, its matches and a drafted reply', async () => {
    const { api, table } = setup();
    const summary = await run(api as unknown as Api);
    expect(summary).toMatchObject({ read: 4, sorter: 'rules', failed: 0, wishes: 1, wishAreas: 1, updated: 4, labels: { REQUEST: 2, LISTING: 1, NOISE: 1 } });

    const wishId = uid('wish.fromGroupPost.9001');
    const wish = table('wishes').get(wishId)!;
    expect(wish).toMatchObject({ name: 'أرض في شارع الجيش لحد 5 مليون', status: 'ACTIVE', dealType: 'SALE', paymentMode: 'CASH', notes: `${GROUP_URL}/posts/9001` });
    expect(wish).not.toHaveProperty('buyerId');
    expect([...table('wishAreas').values()]).toEqual([{ id: uid(`wishArea.fromGroupPost.9001.${ARMY}`), name: 'شارع الجيش - دسوق (عينة)', wishId, areaId: ARMY }]);

    const land = table('groupPosts').get(groupPostId('9001'))!;
    expect(land).toMatchObject({ label: 'REQUEST', template: 'MATCH', replyStatus: 'OPEN', wishId, sortedBy: 'rules', topMatches: 'بيع أرض مباني (عينة) · 3 مليون · في الميزانية' });
    expect(land.draftReply).toContain(`https://wa.me/201099990012?text=${encodeURIComponent(`كود ${land.sourceCode}`)}`);

    const broker = table('groupPosts').get(groupPostId('9002'))!;
    expect(broker).toMatchObject({ label: 'REQUEST', template: 'BROKER', replyStatus: 'OPEN', topMatches: null });
    expect(broker).not.toHaveProperty('wishId');
    const listing = table('groupPosts').get(groupPostId('9003'))!;
    expect(listing).toMatchObject({ label: 'LISTING', sortedBy: 'rules' });
    expect(listing).not.toHaveProperty('replyStatus');
    expect([...table('opsEvents').values()]).toHaveLength(1);
  });

  it('converges on a rerun and leaves a SKIP group\'s requests unanswered', async () => {
    const { api, table } = setup('SKIP');
    await run(api as unknown as Api);
    for (const post of table('groupPosts').values()) post.label = null;
    const again = await run(api as unknown as Api);
    expect(again).toMatchObject({ wishes: 0, wishAreas: 0 });
    expect(table('groupPosts').get(groupPostId('9001'))).toMatchObject({ replyStatus: 'NONE' });
  });

  it('leaves a post the sorter fails on unsorted and counts it', async () => {
    const { api, table } = setup();
    const summary = await runGroupSort(api, { now: NOW, env: {}, budgetMs: 60_000 }, () => ({ id: 'llm:x', sort: async () => Promise.reject(new Error('sorter answer: not JSON')) }));
    expect(summary).toMatchObject({ failed: 4, updated: 0, wishes: 0 });
    expect([...table('groupPosts').values()].every((p) => !p.label)).toBe(true);
  });
});

describe('request.nudge on اليوم', () => {
  const post = {
    id: 'gp1',
    name: 'مطلوب أرض',
    postId: '9001',
    postedAt: '2026-12-13T08:00:00.000Z',
    createdAt: '2026-12-13T08:05:00.000Z',
    template: 'MATCH',
    draftReply: 'أهلاً بحضرتك\nhttps://wa.me/201099990012',
    topMatches: 'بيع أرض مباني (عينة) · 3 مليون · في الميزانية',
    replyStatus: 'OPEN',
    group: { name: 'Desouk (عقارات)', url: { primaryLinkUrl: GROUP_URL } },
    wish: { name: 'أرض في شارع الجيش لحد 5 مليون', budgetMax: { amountMicros: 5e12, currencyCode: 'EGP' } },
  };

  it('reads an open request with its group isolated, the matches, the link and the draft to copy', async () => {
    const api = { readAll: vi.fn(async () => [post, { ...post, id: 'gp2', topMatches: null, wish: null }]) } as unknown as Api;
    const [item, bare] = await GROUPS_DECISIONS['request.nudge'].read(api, NOW);
    expect(item).toMatchObject({
      recordId: 'gp1',
      line: 'طلب في ⁨Desouk (عقارات)⁩: أرض في شارع الجيش لحد 5 مليون',
      detail: `بيع أرض مباني (عينة) · 3 مليون · في الميزانية · ${GROUP_URL}/posts/9001`,
      money: { amount: 5_000_000, currency: 'EGP' },
      dueAt: '2026-12-13T10:00:00.000Z',
      open: { subject: 'groupPost', id: 'gp1' },
      copy: post.draftReply,
    });
    expect(item.version).not.toBe(bare.version);
    expect(bare.detail).toMatch(/^مفيش مطابق دلوقتي · /);
  });

  it('closes it with رديت once: a second click finds it settled', async () => {
    const gql = vi.fn().mockResolvedValueOnce({ updateGroupPosts: [{ id: 'gp1' }] }).mockResolvedValueOnce({ updateGroupPosts: [] });
    const approve = GROUPS_DECISIONS['request.nudge'].approve!;
    expect(await approve.run({ gql } as unknown as Api, 'gp1', NOW)).toBe(true);
    expect(await approve.run({ gql } as unknown as Api, 'gp1', NOW)).toBe(false);
    expect(gql.mock.calls[0][0]).toContain('{ replyStatus: { eq: OPEN } }');
    expect(gql.mock.calls[0][1]).toEqual({ data: { replyStatus: 'REPLIED' } });
  });
});
