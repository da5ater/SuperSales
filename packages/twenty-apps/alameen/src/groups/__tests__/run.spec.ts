import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { GROUPS_DECISIONS } from 'src/command-center/groups/decisions';
import { groupId, groupPostId, parseIngest, runIngest } from 'src/groups/ingest';
import { rulesSorter, sortByRules } from 'src/groups/rules';
import { officeIdOfProfile } from 'src/groups/office';
import { MAX_SORT_FAILURES, planPost, runGroupSort, sightingIdOfText, textHash, type UnsortedPost } from 'src/groups/sort-run';
import { uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';

const NOW = new Date('2026-12-13T10:00:00Z');
const ARMY = 'a1a00000-0000-4000-8000-000001000002';
const ARMY_NAME = 'شارع الجيش - دسوق (عينة)';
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

  it('keeps no post of a group Mohamed put in the trash', async () => {
    const { api, table } = twenty({ groups: [{ id: groupId(GROUP_URL), name: 'عقارات دسوق', deletedAt: '2026-12-01T00:00:00Z' }] });
    const posts = [
      { postId: '9001', text: 'مطلوب أرض في شارع الجيش بـ ٥ مليون' },
      { postId: '9002', text: 'صباح الخير' },
    ];
    expect(await runIngest(api, body(posts), NOW)).toEqual({ created: 0, skipped: 2, groupTrashed: true });
    expect(table('groupPosts').size).toBe(0);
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
    // The CRM's wish.created trigger reports the wish; group-sort emits nothing of its own.
    expect(table('opsEvents').size).toBe(0);
  });

  it('converges on a rerun and leaves a SKIP group\'s requests unanswered', async () => {
    const { api, table } = setup('SKIP');
    await run(api as unknown as Api);
    for (const post of table('groupPosts').values()) post.label = null;
    const again = await run(api as unknown as Api);
    expect(again).toMatchObject({ wishes: 0, wishAreas: 0 });
    expect(table('groupPosts').get(groupPostId('9001'))).toMatchObject({ replyStatus: 'NONE' });
  });

  it('counts a failure on the post and leaves it unsorted; the third failure takes it off the queue', async () => {
    const { api, table } = setup();
    const failing = () => ({ id: 'llm:x', sort: async () => Promise.reject(new Error('sorter answer: not JSON')) });
    const summary = await runGroupSort(api, { now: NOW, env: {}, budgetMs: 60_000 }, failing);
    expect(summary).toMatchObject({ failed: 4, gaveUp: 0, wishes: 0 });
    const land = table('groupPosts').get(groupPostId('9001'))!;
    expect(land).toMatchObject({ label: null, sortFailures: 1, sortError: 'sorter answer: not JSON' });

    for (let run = 2; run <= MAX_SORT_FAILURES; run++) await runGroupSort(api, { now: NOW, env: {}, budgetMs: 60_000 }, failing);
    expect(land).toMatchObject({ label: 'NOISE', sortedBy: 'failed', sortFailures: MAX_SORT_FAILURES });
    expect(await runGroupSort(api, { now: NOW, env: {}, budgetMs: 60_000 }, failing)).toMatchObject({ read: 0 });
  });

  it('lands every other post when one post\'s sorter or wish write throws', async () => {
    const { api, table } = setup();
    const createMany = api.createMany;
    api.createMany = vi.fn(async (singular: string, plural: string, rows: readonly Record<string, unknown>[]) => {
      if (plural === 'Wishes') throw new Error('amountMicros out of range');
      return createMany(singular, plural, rows);
    }) as typeof api.createMany;
    const rules = rulesSorter([ARMY_NAME]);
    const sorter = { id: 'rules', sort: async (text: string) => (text.startsWith('صباح') ? Promise.reject(new Error('timeout')) : rules.sort(text)) };

    const summary = await runGroupSort(api, { now: NOW, env: {}, budgetMs: 60_000 }, () => sorter);
    expect(summary).toMatchObject({ read: 4, failed: 2, wishes: 0, updated: 2, labels: { REQUEST: 1, LISTING: 1 } });
    expect(table('groupPosts').get(groupPostId('9001'))).toMatchObject({ label: null, sortFailures: 1, sortError: 'amountMicros out of range' });
    expect(table('groupPosts').get(groupPostId('9004'))).toMatchObject({ label: null, sortFailures: 1, sortError: 'timeout' });
    expect(table('groupPosts').get(groupPostId('9002'))).toMatchObject({ label: 'REQUEST', template: 'BROKER' });
    expect(table('groupPosts').get(groupPostId('9003'))).toMatchObject({ label: 'LISTING' });
  });

  it('turns a listing into a Sighting with no poster, and a repost of its text in another group into the same one', async () => {
    const text = 'شقة للبيع ١٢٠ متر في شارع الجيش بسعر مليون و٨٠٠ ألف من المالك';
    const other = { name: 'دسوق تاني', url: { primaryLinkUrl: 'https://www.facebook.com/groups/desouk-2' }, replyMode: 'DM_ONLY' };
    const { api, table } = twenty({
      groupPosts: [
        { id: groupPostId('9101'), postId: '9101', text, postedAt: '2026-12-12T09:00:00.000Z', label: null, group: { name: 'عقارات دسوق', url: { primaryLinkUrl: GROUP_URL }, replyMode: 'DM_ONLY' } },
        { id: groupPostId('9102'), postId: '9102', text: `  ${text.replace('١٢٠', '120')} `, postedAt: '2026-12-13T09:00:00.000Z', label: null, group: other },
      ],
      areas: [{ id: ARMY, name: ARMY_NAME }],
      listings: [],
      sightings: [],
    });
    const summary = await run(api as unknown as Api);
    expect(summary).toMatchObject({ failed: 0, sightings: 1, labels: { LISTING: 2 } });

    const id = sightingIdOfText(text);
    expect([...table('sightings').keys()]).toEqual([id]);
    const sighting = table('sightings').get(id)!;
    expect(sighting).toMatchObject({
      name: 'شقة للبيع في شارع الجيش 120 م² بـ 1.8 مليون',
      source: 'FACEBOOK_GROUP',
      postUrl: { primaryLinkUrl: `${GROUP_URL}/posts/9101` },
      contentHash: textHash(text),
      seenAt: '2026-12-12T09:00:00.000Z',
      price: { amountMicros: 1_800_000_000_000, currencyCode: 'EGP' },
      priceUnit: 'TOTAL',
      dealType: 'SALE',
      propertyType: 'APARTMENT',
      areaId: ARMY,
      sizeM2: 120,
      locationPrecision: 'AREA',
    });
    expect(sighting).not.toHaveProperty('posterId');
    expect(sighting).not.toHaveProperty('notes');
    for (const postId of ['9101', '9102']) expect(table('groupPosts').get(groupPostId(postId))).toMatchObject({ label: 'LISTING', sightingId: id, name: sighting.name });

    for (const post of table('groupPosts').values()) post.label = null;
    expect(await run(api as unknown as Api)).toMatchObject({ sightings: 0, labels: { LISTING: 2 } });
    expect(table('sightings').size).toBe(1);
  });

  it('makes a broker post\'s poster an office once, links their posts to it, and answers no request from a blocked office', async () => {
    const group = { name: 'عقارات دسوق', url: { primaryLinkUrl: GROUP_URL }, replyMode: 'DM_ONLY' };
    const author = (id: number) => ({ primaryLinkUrl: `${GROUP_URL}/user/${id}/` });
    const post = (postId: string, text: string, by: number | null) => ({ id: groupPostId(postId), postId, text, label: null, group, authorLink: by ? author(by) : null });
    const key = 'https://www.facebook.com/profile.php?id=100012345';
    const { api, table } = twenty({
      // The post that names no office comes first: the office still ends up with the name the other one gives.
      groupPosts: [
        post('9202', 'يتوفر لدينا محلات تجارية للبيع والإيجار بجميع المساحات', 100012345),
        post('9201', 'لدينا جميع المساحات شقق ومحلات للبيع والإيجار في دسوق، مكتب البيت السعيد للتسويق العقاري', 100012345),
        post('9203', 'مطلوب أرض في شارع الجيش بـ ٥ مليون كاش', 7),
        post('9204', 'تشكيلة شقق للإيجار مفروش وفاضي في وسط البلد وشارع الجيش، تواصل معنا', null),
        post('9205', 'مطلوب شقة في شارع الجيش بـ ٢ مليون', 100012345),
      ],
      areas: [{ id: ARMY, name: ARMY_NAME }],
      listings: [],
      sightings: [],
      companies: [{ id: 'blocked', deletedAt: null, relationship: 'BLOCKED', facebookPage: { primaryLinkUrl: 'https://www.facebook.com/profile.php?id=7' } }],
    });
    // Twenty refuses a link to a company that does not exist yet: every post is written after its office.
    const update = api.updateByValue;
    api.updateByValue = vi.fn(async (singular: string, plural: string, changes: readonly { id: string; value: Record<string, unknown> }[], data: (v: Record<string, unknown>) => Record<string, unknown>) => {
      for (const { value } of changes) if (value.officeId && !table('companies').has(value.officeId as string)) throw new Error('foreign key: no such company');
      return update(singular, plural, changes, data);
    }) as typeof api.updateByValue;
    const summary = await run(api as unknown as Api);
    expect(summary).toMatchObject({ failed: 0, offices: 1, labels: { BROKER: 3, REQUEST: 2 } });

    const id = officeIdOfProfile(key);
    expect(table('companies').get(id)).toMatchObject({ id, name: 'مكتب البيت السعيد للتسويق العقاري', officeType: 'OFFICE', facebookPage: { primaryLinkUrl: key } });
    expect(table('companies').size).toBe(2);
    for (const postId of ['9201', '9202', '9205']) expect(table('groupPosts').get(groupPostId(postId))).toMatchObject({ officeId: id });
    // A broker post with no poster's link stays a label.
    expect(table('groupPosts').get(groupPostId('9204'))).not.toHaveProperty('officeId');
    // The blocked office's request is linked and gets no reply; a known office's request is still answered.
    expect(table('groupPosts').get(groupPostId('9203'))).toMatchObject({ label: 'REQUEST', officeId: 'blocked', replyStatus: 'NONE' });
    expect(table('groupPosts').get(groupPostId('9205'))).toMatchObject({ label: 'REQUEST', replyStatus: 'OPEN' });

    for (const row of table('groupPosts').values()) row.label = null;
    expect(await run(api as unknown as Api)).toMatchObject({ offices: 0, failed: 0 });
    expect(table('companies').size).toBe(2);
  });

  it('reads the unsorted posts oldest first', async () => {
    const { api } = setup();
    await run(api as unknown as Api);
    expect((api.gql as unknown as { mock: { calls: string[][] } }).mock.calls[0][0]).toContain('orderBy: [{ postedAt: AscNullsFirst }]');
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
      line: 'طلب في ⁨Desouk (عقارات)⁩: ⁨أرض في شارع الجيش لحد 5 مليون⁩',
      detail: `⁨بيع أرض مباني (عينة)⁩ · 3 مليون · في الميزانية · ${GROUP_URL}/posts/9001`,
      money: { amount: 5_000_000, currency: 'EGP' },
      dueAt: '2026-12-13T10:00:00.000Z',
      open: { subject: 'groupPost', id: 'gp1' },
      copy: post.draftReply,
    });
    expect(item.version).not.toBe(bare.version);
    expect(bare.detail).toMatch(/^مفيش مطابق دلوقتي · /);
    expect(bare.line).toBe('طلب في ⁨Desouk (عقارات)⁩: ⁨مطلوب أرض⁩');
  });

  it('isolates an offer name that holds the separator, and leaves an empty wish out of the line', async () => {
    const api = { readAll: vi.fn(async () => [{ ...post, name: null, wish: null, topMatches: 'شقة · دور تاني · 2 مليون · في الميزانية' }]) } as unknown as Api;
    const [item] = await GROUPS_DECISIONS['request.nudge'].read(api, NOW);
    expect(item.line).toBe('طلب في ⁨Desouk (عقارات)⁩');
    expect(item.detail?.startsWith('⁨شقة · دور تاني⁩ · 2 مليون · في الميزانية · ')).toBe(true);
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

describe('planPost for a listing', () => {
  const ctx = { sortedBy: 'rules', now: NOW, areaIds: new Map([[ARMY_NAME, ARMY]]), offers: [], whatsapp: undefined };
  const post = (postId: string, text: string, url: string | null = GROUP_URL): UnsortedPost => ({
    id: groupPostId(postId),
    postId,
    text,
    postedAt: null,
    sortFailures: 0,
    group: { name: 'عقارات دسوق', url: { primaryLinkUrl: url }, replyMode: 'DM_ONLY' },
  });

  it('takes the Sighting\'s id from the text, so two posts of one text plan one Sighting', () => {
    const text = 'محل للإيجار في شارع الجيش ٤٥ متر ٣٠٠٠ جنيه في الشهر';
    const [first, second] = [post('1', text), post('2', text, 'https://www.facebook.com/groups/other')].map((p) => planPost(p, sortByRules(text, [ARMY_NAME]), ctx));
    expect(first.sighting?.id).toBe(uid(`sighting.fromGroupText.${textHash(text)}`));
    expect(second.sighting?.id).toBe(first.sighting?.id);
    expect(first.sighting).toMatchObject({ name: 'محل للإيجار في شارع الجيش 45 م² بـ 3,000 ج في الشهر', dealType: 'RENT', seenAt: NOW.toISOString() });
    expect(first.update).toMatchObject({ label: 'LISTING', sightingId: first.sighting?.id });
    expect(first.planned).toBeNull();
  });

  it('writes no poster, name or phone from the post, only its link', () => {
    const text = 'شقة للبيع في شارع الجيش كلمني على 01099990050 أبو أحمد';
    const { sighting } = planPost(post('3', text), sortByRules(text, [ARMY_NAME]), ctx);
    expect(Object.keys(sighting!).sort()).toEqual(
      ['areaId', 'contentHash', 'dealType', 'id', 'locationPrecision', 'name', 'postUrl', 'price', 'priceUnit', 'propertyType', 'seenAt', 'sizeM2', 'source'].sort(),
    );
    expect(JSON.stringify(sighting)).not.toMatch(/01099990050|أحمد/);
  });

  it('still makes a Sighting of a listing the sorter read nothing from, placed nowhere', () => {
    const text = 'للإيجار حاجة حلوة جدا';
    const { sighting } = planPost(post('4', text, null), { label: 'LISTING', wantsBroker: false, wish: null, offer: null }, ctx);
    expect(sighting).toMatchObject({ name: 'عقار للإيجار', dealType: 'RENT', propertyType: null, areaId: null, sizeM2: null, locationPrecision: 'UNKNOWN', price: { amountMicros: null } });
    expect(sighting).not.toHaveProperty('postUrl');
  });

  it('makes no Sighting of a request, a broker or noise', () => {
    for (const text of ['مطلوب شقة في شارع الجيش', 'لدينا جميع المساحات شقق للبيع', 'صباح الخير']) {
      expect(planPost(post('5', text), sortByRules(text, [ARMY_NAME]), ctx).sighting).toBeNull();
    }
  });
});
