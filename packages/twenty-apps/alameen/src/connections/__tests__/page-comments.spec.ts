import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { parseComments, receiveComments } from 'src/connections/page-comments';
import { type PageFeed } from 'src/connections/page-feed';
import * as jobs from 'src/jobs/api';
import route from 'src/logic-functions/page-comments.logic-function';

const env = { FB_PAGE_ID: '123', FB_COMMENTS_APP_ID: '456' };
const subscribed = (): Promise<PageFeed> => Promise.resolve({ state: 'subscribed', pageId: '123', appId: '456', replyMissing: [] });
const value = { item: 'comment', verb: 'add', post_id: '123_456', comment_id: '456_789', from: { id: '987' }, message: 'بكام؟', created_time: 1700000000 };
const change = (fields: object = {}) => ({ field: 'feed', value: { ...value, ...fields } });
const entry = (...changes: unknown[]) => ({ id: '123', time: 1700000001, changes });
const payload = (...changes: unknown[]) => ({ object: 'page', entry: [entry(...changes)] });
const parse = (...changes: unknown[]) => [...parseComments(payload(...changes), '123').values()];
const edit = change({ verb: 'edited', from: undefined, message: undefined });
const remove = change({ verb: 'remove', post_id: undefined, from: undefined, message: undefined });

const storage = () => {
  const rows = new Map<string, Record<string, unknown>>();
  const batches: number[] = [];
  const api: Pick<ReturnType<typeof jobs.createApi>, 'readWhereIn' | 'createMany' | 'updateByValueIds'> = {
    async readWhereIn<T>(_plural: string, _fields: string, _field: string, keys: readonly string[], extra = '') {
      return keys.filter((key) => rows.has(key) && (!rows.get(key)?.deletedAt || extra.includes(jobs.WITH_DELETED))).map((key) => ({ ...rows.get(key) } as T));
    },
    async createMany(_singular, _plural, records) {
      if (records.some((record) => rows.has(String(record.id)))) throw new Error('A duplicate entry was detected');
      batches.push(records.length);
      for (const record of records) rows.set(String(record.id), record);
      return records.length;
    },
    async updateByValueIds(_singular, _plural, changes, data, guard) {
      const updated = [];
      for (const { id, value } of changes) {
        const current = rows.get(id)!;
        if (current.deletedAt && !guard?.includes(jobs.WITH_DELETED)) continue;
        if (!guard?.includes(String(current.status))) continue;
        rows.set(id, { ...current, ...data(value) });
        updated.push(id);
      }
      return updated;
    },
  };
  return { rows, batches, api, deliver: (...changes: unknown[]) => receiveComments(api, env, JSON.stringify(payload(...changes)), subscribed) };
};

describe('Page feed receipt', () => {
  it('keeps only the selected Page, full keys, original text and event time', () => {
    const body = { object: 'page', entry: [null, { ...entry(change({ comment_id: '456_999' })), id: '321' }, entry(null, change(), change())] };
    const comments = [...parseComments(body, '123').values()];
    expect(comments).toEqual([{
      id: expect.any(String), name: 'تعليق 456_789', commentKey: '456_789', postKey: '123_456', pageKey: '123',
      commentText: 'بكام؟', status: 'RECEIVED', occurredAt: '2023-11-14T22:13:20.000Z',
    }]);
    expect(parseComments({ ...body, object: 'user' }, '123').size).toBe(0);
    expect(parseComments(body, undefined).size).toBe(0);
    expect(parse(change({ message: ' بكام؟ ' }))[0].commentText).toBe(' بكام؟ ');
  });

  it('keeps only the display name until the comment changes', async () => {
    const { deliver, rows } = storage();
    const named = change({ from: { id: '987', name: ' سارة ' } });
    expect(parse(change(), named)).toMatchObject([{ authorName: 'سارة' }]);
    await deliver(change());
    await deliver(named);
    await deliver(named);
    expect([...rows.values()]).toMatchObject([{ authorName: 'سارة' }]);
    await deliver(edit);
    expect([...rows.values()]).toMatchObject([{ authorName: null }]);
    expect(parse(change({ from: { id: '987', name: 12 } }))[0]).not.toHaveProperty('authorName');
  });

  it('drops unrelated changes, unknown authors, self replies and malformed identities before checking access', async () => {
    const check = vi.fn(subscribed);
    const { api, rows } = storage();
    const body = payload(
      { ...change(), field: 'messages' }, change({ item: 'reaction' }), change({ verb: 'like' }),
      change({ from: { id: '123' } }), change({ from: undefined }), change({ from: null }), change({ from: {} }), change({ post_id: null }), change({ from: { id: 123 } }),
      change({ post_id: '1234_456' }), change({ post_id: '456' }), change({ post_id: '123_456_789' }),
      change({ comment_id: null }), change({ comment_id: '456_789?' }), change({ created_time: -1 }),
      change({ message: '' }), change({ message: 'x'.repeat(16001) }),
    );
    await receiveComments(api, env, JSON.stringify(body), check);
    expect(check).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it('requires the selected Page and app with a confirmed subscription', async () => {
    const { api, rows } = storage();
    for (const feed of [{ state: 'available' }, { pageId: '321' }, { appId: '654' }] as const) {
      await expect(receiveComments(api, env, JSON.stringify(payload(change())), async () => ({ ...await subscribed(), ...feed } as PageFeed))).rejects.toThrow();
    }
    expect(rows.size).toBe(0);
  });

  it('honors a signed removal even while access checks fail for new comments', async () => {
    const { api, rows, deliver } = storage();
    await deliver(change());
    const body = payload(remove, change({ comment_id: '456_999' }));
    await expect(receiveComments(api, env, JSON.stringify(body), async () => ({ state: 'reconnect', detail: 'offline' }))).rejects.toThrow();
    expect([...rows.values()]).toMatchObject([{ status: 'REMOVED', commentText: null }]);
  });

  it.each([
    { verb: 'edited', from: {} },
    { verb: 'remove', from: null },
    { verb: 'remove', post_id: null },
  ])('clears text on a signed sparse callback %o', async (fields) => {
    const { api, rows, deliver } = storage();
    await deliver(change());
    const rawBody = JSON.stringify(payload(change(fields)));
    const signature = createHmac('sha256', 'local-test').update(rawBody).digest('hex');
    vi.stubEnv('FB_PAGE_ID', env.FB_PAGE_ID);
    vi.stubEnv('FB_COMMENTS_APP_SECRET', 'local-test');
    const mock = vi.spyOn(jobs, 'createApi').mockReturnValue({ ...jobs.createApi(), ...api });
    try {
      const post = (body: string) => route.config.handler({ rawBody: body, headers: { 'x-hub-signature-256': 'sha256=' + signature } } as never);
      expect(await post(rawBody + ' ')).toEqual({ ok: false });
      expect([...rows.values()]).toMatchObject([{ status: 'RECEIVED', commentText: value.message }]);
      expect(await post(rawBody)).toEqual({ ok: true });
      expect([...rows.values()]).toMatchObject([{ status: fields.verb === 'remove' ? 'REMOVED' : 'RECHECK', commentText: null }]);
    } finally {
      mock.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('invalidates in the trash without restoring, even if the original arrives after restore', async () => {
    const { rows, deliver } = storage();
    await deliver(change());
    const [id, original] = [...rows][0];
    const deletedAt = '2023-11-14T22:13:21Z';
    rows.set(id, { ...original, deletedAt });
    await deliver(remove);
    expect(rows.get(id)).toMatchObject({ deletedAt, status: 'REMOVED', commentText: null });
    rows.set(id, { ...rows.get(id), deletedAt: null });
    await deliver(change());
    expect(rows.get(id)).toMatchObject({ status: 'REMOVED', commentText: null });
  });

  it('refuses to acknowledge a missed write unless another delivery already cleared the text', async () => {
    const { api, rows, deliver } = storage();
    await deliver(change());
    api.updateByValueIds = async () => [];
    await expect(deliver(remove)).rejects.toThrow();
    api.updateByValueIds = async () => {
      const [id, original] = [...rows][0];
      rows.set(id, { ...original, status: 'REMOVED', commentText: null });
      return [];
    };
    await expect(deliver(edit)).resolves.toEqual({ ok: true });
  });

  it('checks one subscription per delivery, chunks over 200 and deduplicates overlapping batches', async () => {
    const { api, batches, rows, deliver } = storage();
    const check = vi.fn(subscribed);
    const many = Array.from({ length: 201 }, (_, i) => change({ comment_id: '456_' + (i + 1) }));
    await receiveComments(api, env, JSON.stringify(payload(...many, many[0])), check);
    expect(check).toHaveBeenCalledOnce();
    expect(batches).toEqual([200, 1]);
    await deliver(many[0], change());
    expect(rows.size).toBe(202);
  });

  it('invalidates edits and conflicting copies, never trusts a delayed add', async () => {
    for (const invalidate of [edit, change({ verb: 'edited', message: 'لسه متاحة؟' }), change({ message: 'لسه متاحة؟' }), change({ post_id: '123_999' })]) {
      const { deliver, rows } = storage();
      await deliver(change());
      await deliver(invalidate);
      await deliver(change());
      expect([...rows.values()]).toMatchObject([{ status: 'RECHECK', commentText: null }]);
    }
    expect(parse(edit, change())).toMatchObject([{ status: 'RECHECK', commentText: null }]);
  });

  it('clears deleted text even on sparse removals, racing edits and late redelivery', async () => {
    for (const first of [change(), remove]) {
      const { deliver, rows } = storage();
      await deliver(first);
      await Promise.all([deliver(remove), deliver(edit)]);
      await deliver(change(), edit);
      expect([...rows.values()]).toMatchObject([{ status: 'REMOVED', commentText: null }]);
    }
    expect(parse(change(), remove, edit)).toMatchObject([{ status: 'REMOVED', commentText: null }]);
  });
});

describe('comment privacy after a Page change', () => {
  it('advances repeated sparse edits under separate timestamp bounds, including in trash', async () => {
    const { api, rows, deliver } = storage();
    const update = vi.spyOn(api, 'updateByValueIds');
    const sparse = { field: 'feed', value: { item: 'comment', verb: 'edited', comment_id: value.comment_id } };
    const at = (time: number) => receiveComments(api, env, JSON.stringify({ object: 'page', entry: [{ ...entry(sparse), time }] }), subscribed);
    await deliver(change());
    const [id, original] = [...rows][0];
    rows.set(id, { ...original, deletedAt: '2023-11-14T22:13:21.000Z' });
    await at(1700000002);
    await at(1700000003);
    const guard = update.mock.calls[1][4];
    expect(guard).toContain('status: { eq: RECHECK }');
    expect(guard).toContain('{ occurredAt: { gte: "2023-11-14T22:13:22.000Z" } }');
    expect(guard).toContain('{ occurredAt: { lt: "2023-11-14T22:13:22.001Z" } }');
    expect(guard).toContain(jobs.WITH_DELETED);
    await at(1700000003);
    await at(1700000002);
    expect(update).toHaveBeenCalledTimes(2);
    expect(rows.get(id)).toMatchObject({ status: 'RECHECK', occurredAt: '2023-11-14T22:13:23.000Z', commentText: null, postKey: '123_456' });
    await deliver(remove);
    await at(1700000004);
    expect(rows.get(id)).toMatchObject({ status: 'REMOVED', commentText: null });
  });

  it('fills the post after a sparse edit and advances only on a newer edit without reviving text', async () => {
    const { api, rows, deliver } = storage();
    await deliver(change({ verb: 'edited', post_id: null }));
    await deliver(change());
    expect([...rows.values()]).toMatchObject([{ status: 'RECHECK', postKey: '123_456', commentText: null, occurredAt: '2023-11-14T22:13:21.000Z' }]);
    const later = { object: 'page', entry: [{ ...entry(edit), time: 1700000005 }] };
    await receiveComments(api, env, JSON.stringify(later), subscribed);
    await deliver(edit, change());
    expect([...rows.values()]).toMatchObject([{ status: 'RECHECK', postKey: '123_456', commentText: null, occurredAt: '2023-11-14T22:13:25.000Z' }]);
    await deliver(remove);
    await receiveComments(api, env, JSON.stringify(later), subscribed);
    expect([...rows.values()]).toMatchObject([{ status: 'REMOVED', commentText: null }]);
  });

  it('retains the post for a sparse edit and honors moderator deletion', async () => {
    const { rows, deliver } = storage();
    await deliver(change(), change({ verb: 'edited', post_id: undefined }));
    expect([...rows.values()]).toMatchObject([{ postKey: '123_456', status: 'RECHECK', commentText: null }]);
    await deliver(change({ verb: 'remove', from: { id: '123' } }));
    expect([...rows.values()]).toMatchObject([{ status: 'REMOVED', commentText: null }]);
  });

  it('only invalidates existing identities from a former Page without requesting access or creating unrelated records', async () => {
    const { api, rows, deliver } = storage();
    await deliver(change());
    const check = vi.fn(subscribed);
    await receiveComments(api, { FB_PAGE_ID: '999' }, JSON.stringify(payload(edit, change({ comment_id: '456_123' }), change({ verb: 'remove', comment_id: '456_444' }))), check);
    expect([...rows.values()]).toMatchObject([{ status: 'RECHECK', commentText: null }]);
    await receiveComments(api, {}, JSON.stringify(payload(remove)), check);
    await deliver(change());
    expect([...rows.values()]).toMatchObject([{ status: 'REMOVED', commentText: null }]);
    expect(check).not.toHaveBeenCalled();
  });
});
