import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { facebookAction, facebookReturn } from 'src/connections/facebook-consent';
import { type Listing, pageAnswer, pageMapping } from 'src/connections/page-answer';
import { reviewReply } from 'src/connections/page-reply';
import { sessionAction, trialHealth, trialOrigin } from 'src/connections/trial';
import { uid } from 'src/ids';
import { answers, approvalWindow, prompts } from 'src/vivia/answer';

const listing = (): Listing & { deletedAt: string | null } => {
  const id = randomUUID();
  const propertyId = randomUUID();
  return {
    id, deletedAt: null, propertyId, property: { id: propertyId, deletedAt: null }, status: 'AVAILABLE', lastConfirmedAt: new Date().toISOString(), updatedAt: '1',
    limitedReplies: `on:${id}:${propertyId}:${randomUUID()}`, installmentYears: null, askingPrice: { amountMicros: '1500000000000', currencyCode: 'EGP' },
  };
};
const caption = 'السعر المعلن: 1500000 جنيه';
const page = '700100200300';
const parent = '456_789';
const after: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of after.splice(0)) await close(); });

const fixture = async (consent?: string) => {
  const path = '../../../../../../.claude/skills/verify/connections.mjs';
  const { startStandIn } = await import(path);
  const stand = await startStandIn();
  after.push(stand.close);
  const env: Record<string, string> = { FB_PAGE_ID: page, FB_COMMENTS_APP_ID: '90235', APPLICATION_ID: randomUUID(),
    FB_GRAPH_URL: stand.url, TEST_CONNECTION_ORIGIN: stand.url,
    TWENTY_APP_ACCESS_TOKEN: 'a.' + Buffer.from(JSON.stringify({ userWorkspaceId: 'caller' })).toString('base64url') + '.b' };
  const meta = { metadata: async <T>(_q: string, vars?: Record<string, unknown>) => {
    env[String(vars?.k)] = String(vars?.v);
    return { updateOneApplicationVariable: true } as T;
  } };
  const login = async (account: string) => {
    const start = await sessionAction(meta, env, { account, action: 'start' });
    const finish = { account, action: 'finish', challenge: start.challenge };
    expect((await sessionAction(meta, env, finish)).done).toBeFalsy();
    const response = await fetch(start.url!, { method: 'POST', headers: { origin: stand.url } });
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect((await sessionAction(meta, { ...env, APPLICATION_ID: 'other' }, finish)).done).toBeFalsy();
    const result = await sessionAction(meta, env, finish);
    expect(result.done).toBe(true);
    expect(JSON.stringify(result)).not.toContain('trial-');
    expect((await sessionAction(meta, env, finish)).done).toBeFalsy();
  };
  if (consent) {
    env.FB_COMMENTS_APP_SECRET = randomUUID();
    stand.facebook.redirect = env.FB_COMMENTS_REDIRECT_URI = 'http://localhost:3222/s/facebook-return';
    let row: Record<string, unknown> | undefined;
    const store = {
      ...meta,
      readWhereIn: async <T>() => (row ? [row] : []) as T[],
      createMany: async (_name: string, _plural: string, rows: readonly Record<string, unknown>[]) => {
        row = rows[0];
        return 1;
      },
      updateByValue: async <T>(_name: string, _plural: string, changes: readonly { value: T }[], data: (v: T) => object) => {
        row = { ...row, ...data(changes[0].value) };
        return 1;
      },
    };
    const start = await facebookAction(store, env, { action: 'facebook-start', mode: 'local', pageId: page });
    if (!('url' in start) || new URL(start.url).origin !== stand.url) throw new Error('Expected local consent');
    const response = await fetch(start.url, { method: 'POST', redirect: 'manual', headers: { origin: stand.url }, body: 'choice=' + consent });
    expect(response.status).toBe(303);
    await facebookReturn(store, env, Object.fromEntries(new URL(response.headers.get('location')!).searchParams));
    const selection = { challenge: start.challenge, pageId: page };
    expect(await facebookAction(store, env, { action: 'facebook-pages', ...selection })).toHaveProperty('pages');
    expect(await facebookAction(store, env, { action: 'facebook-confirm', ...selection })).toHaveProperty('done', true);
  } else await login('page');
  const comment = { id: uid('pageComment.' + page + '.' + parent), commentKey: parent, pageKey: page, postKey: page + '_456',
    updatedAt: new Date().toISOString(), commentText: 'بكام؟', status: 'RECEIVED', replyState: null as string | null };
  const row = { id: parent, post: { id: comment.postKey }, message: comment.commentText, can_comment: true, paused: false,
    takeover: false, optedOut: false, replies: [] as Record<string, unknown>[], loseAck: false };
  stand.trial.parents.set(parent, row);
  const post = { id: randomUUID(), updatedAt: new Date().toISOString(), listing: listing(), caption, status: 'PUBLISHED', channel: 'FB_PAGE', externalPostId: comment.postKey };
  const posts = [post];
  const control = { stop: false };
  const api = {
    readWhereIn: async <T>(name: string, fields: string) => {
      if (name === 'posts') expect(fields).toMatch(/listing \{[^{}]*deletedAt[^{}]*property \{ id deletedAt \}/);
      return (name === 'pageComments' ? [{ ...comment }] : name === 'posts' ? posts : []) as T[];
    },
    readAll: async <T>(_name: string, _fields: string, filter?: string) => (control.stop ? [{ id: filter?.match(/[a-f0-9-]{36}/)?.[0], off: true }] : []) as T[],
    updateByValue: async <T>(_name: string, _plural: string, changes: readonly { value: T }[], _data: unknown, guard = '') => {
      if (comment.replyState ? !guard.includes(JSON.stringify(comment.replyState)) : !guard.includes('NOT_NULL')) return 0;
      comment.replyState = String(changes[0].value);
      return 1;
    },
  };
  const mapping = uid(JSON.stringify([comment.postKey, post.id, post.listing.id, null]));
  const run = (action = 'preview', revision?: string) => reviewReply(api, env, { action, revision, id: comment.id, mapping });
  const issue = (revision?: string) => run('deliver', revision);
  const subscribe = await fetch(stand.url + '/v26.0/' + page + '/subscribed_apps', { method: 'POST',
    headers: { Authorization: 'Bearer vfy-pg148' }, body: 'subscribed_fields=feed' });
  expect(subscribe.ok).toBe(true);
  return { stand, row, env, meta, login, run, issue, post, posts, control, comment, api };
};

it('reviews a subscribed Page without trial consent and never authorizes a delivery', async () => {
  const { stand, api, env, comment, post, posts } = await fixture();
  env.TEST_CONNECTION_ORIGIN = '';
  env.FB_COMMENTS_USER_TOKEN = 'vfy-u235';
  const mapping = pageMapping(comment, post, post.listing);
  const review = (action: string, reviewKey?: string) => reviewReply(api, env, { id: comment.id, mapping, action, reviewKey });
  const preview = await review('page-preview');
  expect(preview.source).toContain('السعر المطلوب مطابق');
  expect(preview.text).toContain('جنيه');
  expect(preview.parent).toBe(parent);
  expect(preview.revision).toBeUndefined();
  expect(preview.reviewKey).toBeTruthy();
  expect((await review('deliver', preview.reviewKey)).receipt).toBeUndefined();
  await review('takeover');
  const take = () => review('page-takeover', preview.reviewKey);
  stand.access.revoked = true;
  expect((await review('page-preview')).text).toBeUndefined();
  expect((await take()).message).toContain('جدّد');
  stand.access.revoked = false;
  posts.push(post);
  expect((await take()).message).toContain('ربط');
  posts.pop();
  post.listing.installmentYears = 3;
  expect((await take()).message).toContain('اتغيّرت');
  post.listing.installmentYears = null;
  comment.status = 'RECHECK';
  expect((await take()).message).toContain('اتعدّل');
  comment.status = 'RECEIVED';
  expect(comment.replyState).toBeNull();
  expect((await take()).message).toContain('يدويًا');
  expect(comment.replyState).toBe('manual');
  expect((await review('page-preview')).text).toBeUndefined();
  expect(stand.trial.access.posts).toBe(0);
});

describe('local Page trial', () => {
  it('prepares without authorizing delivery on a read-only saved Page connection', async () => {
    const { env, run, issue, stand, row } = await fixture('yes');
    expect((await trialHealth({ ...env }))[0].lastAlive).toBeTruthy();
    const preview = await run();
    expect(preview.text).toContain('جنيه');
    expect(preview.revision).toBeUndefined();
    expect((await issue()).receipt).toBeUndefined();
    row.message = 'اتغير السؤال';
    expect((await run()).text).toBeUndefined();
    row.message = 'بكام؟';
    row.replies.push({ id: '123' });
    expect((await run()).message).toContain('بالفعل');
    expect(stand.trial.access.posts).toBe(0);
  });

  it('requires explicit local reply consent and rechecks the saved Page connection before delivery', async () => {
    const { env, run, issue, stand } = await fixture('reply');
    expect((await trialHealth({ ...env }))[0].warning).toBeNull();
    const { revision } = await run();
    expect(revision).toBeTruthy();
    const installation = env.APPLICATION_ID;
    env.APPLICATION_ID = randomUUID();
    expect((await issue(revision)).receipt).toBeUndefined();
    env.APPLICATION_ID = installation;
    stand.trial.access.engagement = false;
    expect((await issue(revision)).receipt).toBeUndefined();
    stand.trial.access.engagement = true;
    expect(stand.trial.access.posts).toBe(0);
    await Promise.all([issue(revision), issue(revision)]);
    expect((await run()).receipt).toBeTruthy();
    expect(stand.trial.access.posts).toBe(1);
  });

  it('binds consent to the operator and application, keeps revocable sessions and rejects non-loopback origins', async () => {
    const { login, meta, env, stand } = await fixture();
    stand.trial.access.expiresIn = 3;
    await login('vivia');
    const healthy = await trialHealth({ ...env });
    expect(healthy[0].warning).toBeNull();
    expect(healthy[1].lastAlive).toBeTruthy();
    expect(healthy[1].warning).toContain('قربت');
    const cached = { ...env };
    await sessionAction(meta, env, { account: 'vivia', action: 'revoke' });
    expect(env.VIVIA_TEST_SESSION).toBe('');
    expect((await trialHealth(cached))[1].warning).toContain('سجّل');
    for (const origin of ['https://graph.facebook.com', 'http://127.0.0.1:8010@evil.test', 'http://localhost:8000']) {
      expect(trialOrigin({ TEST_CONNECTION_ORIGIN: origin, FB_GRAPH_URL: origin })).toBeNull();
    }
  });
  it('recovers after provider state loss and refuses an expired grant', async () => {
    const { env, login, run, issue, stand } = await fixture();
    const { revision } = await run();
    const old = env.FB_COMMENTS_USER_TOKEN;
    stand.trial.expire();
    expect((await issue(revision)).receipt).toBeUndefined();
    expect(stand.trial.access.posts).toBe(0);
    stand.trial.forgetSessions();
    await login('page');
    expect(env.FB_COMMENTS_USER_TOKEN).not.toBe(old);
    expect((await run()).text).toContain('جنيه');
  });
  it('holds before review if the published post changed listings and lets a human take over', async () => {
    const { post, run } = await fixture();
    post.listing = listing();
    expect(await run()).toMatchObject({ canTakeOver: true, message: expect.stringContaining('ربط البوست') });
    expect((await run('takeover')).message).toContain('يدويًا');
  });
  it('allows only the public asking price, current availability and exactly one reviewed term', () => {
    const l = listing();
    const now = new Date();
    const ask = (words: string, text = caption) => pageAnswer(words, l, text, [], now, []);
    expect(ask('بكام؟').text).toContain('جنيه');
    expect(ask('لسه متاحة؟').text).toContain('أيوه');
    expect(ask('ينفع تقسيط خمس سنين؟').text).toBeUndefined();
    const proof = { id: 'q', listingId: l.id, propertyId: l.propertyId, topic: 'terms', source: 'document', decision: 'yes', from: +now, until: +now + approvalWindow };
    const item = { id: 'q', listingId: l.id, question: prompts.terms, answer: answers.terms.yes, answerApproval: JSON.stringify(proof) };
    expect(pageAnswer('ينفع تقسيط خمس سنين؟', l, caption, [item], now, []).text).toBe(answers.terms.yes);
    l.installmentYears = 3;
    expect(pageAnswer('ينفع تقسيط خمس سنين؟', l, caption, [item], now, []).text).toBeUndefined();
    expect(ask('بكام؟', 'رقم المالك 01000000000').text).toBeUndefined();
    expect(ask('بكام؟ عنوان ورقم المالك').text).toBeUndefined();
    l.lastConfirmedAt = '2000-01-01';
    expect(ask('بكام؟').message).toContain('قديم');
  });
  it('holds a complete offer without a live grant even after an operator approved a draft', async () => {
    const { run, issue, post, stand, api } = await fixture();
    const { revision } = await run();
    expect(revision).toBeTruthy();
    const update = api.updateByValue;
    api.updateByValue = async (...args) => {
      const count = await update(...args);
      Object.assign(post.listing, { viviaReady: true, limitedReplies: 'off:paused' });
      return count;
    };
    expect((await issue(revision)).receipt).toBeUndefined();
    expect(stand.trial.access.posts).toBe(0);
    for (const change of [{ limitedReplies: null }, { status: 'WITHDRAWN' }, { property: null },
      { property: { id: post.listing.propertyId, deletedAt: new Date().toISOString() } }]) {
      Object.assign(post.listing, listing(), change);
      expect(pageAnswer('بكام؟', post.listing, caption, [], new Date(), []).text).toBeUndefined();
    }
  });
  it('withholds the price when a published post still references a deleted offer', async () => {
    const { post, run, stand } = await fixture();
    post.listing.deletedAt = new Date().toISOString();
    expect((await run()).text).toBeUndefined();
    expect(stand.trial.access.posts).toBe(0);
  });
  it('races two approvals, then replays one nested receipt', async () => {
    const { run, issue, stand } = await fixture();
    const { revision, text } = await run();
    expect(text).toContain('جنيه');
    await Promise.all([issue(revision), issue(revision)]);
    expect((await issue(revision)).receipt).toBeTruthy();
    expect(stand.trial.access.posts).toBe(1);
    expect(stand.trial.delivered).toMatchObject([{ parent: { id: parent }, message: text }]);
  });
  it.each([undefined, 'reply'])('never unlocks a lost acknowledgment on delayed history, another author, parent or changed wording (%s)', async (consent) => {
    const { run, issue, stand, row } = await fixture(consent);
    row.loseAck = true;
    const { revision } = await run();
    expect((await issue(revision)).message).toContain('مش مؤكدة');
    const reply = row.replies.pop()!;
    expect((await issue(revision)).receipt).toBeUndefined();
    for (const change of [{ from: { id: 'other' } }, { message: 'different' }, { parent: { id: 'wrong' } }]) {
      row.replies = [{ ...reply, ...change }];
      expect((await issue(revision)).receipt).toBeUndefined();
    }
    row.replies = [reply];
    expect((await run()).receipt).toBe(reply.id);
    expect(stand.trial.access.posts).toBe(1);
  });
  it('explains each parent hold during preview and delivery without sending', async () => {
    const { run, issue, stand, row } = await fixture('reply');
    const { revision } = await run();
    expect(revision).toBeTruthy();
    const original = { ...row };
    for (const [change, reason] of [
      [{ paused: true }, 'متوقف مؤقتًا'],
      [{ takeover: true }, 'يدويًا'],
      [{ optedOut: true }, 'طلب عدم الرد'],
      [{ can_comment: false }, 'الردود مقفولة'],
      [{ message: 'سؤال مختلف' }, 'التعليق اتغيّر'],
      [{ post: { id: 'other' } }, 'التعليق اتغيّر'],
      [{ paused: undefined }, 'تعذّر التأكد'],
    ] as const) {
      Object.assign(row, original, change);
      for (const result of [await run(), await issue(revision)]) {
        expect(result).toEqual({ message: expect.stringContaining(reason) });
      }
    }
    expect(stand.trial.access.posts).toBe(0);
  });
  it.each([undefined, 'reply'])('stops on changed terms, ambiguity, missing access, a manual reply and takeover (%s)', async (consent) => {
    const { run, issue, stand, row, post, posts, control, env } = await fixture(consent);
    const { revision } = await run();
    post.listing.installmentYears = 5;
    expect((await issue(revision)).message).toContain('اتغيّرت');
    post.listing.installmentYears = null;
    posts.push(post);
    expect((await run()).text).toBeUndefined();
    posts.pop();
    const access = stand.trial.access;
    for (const [value, field] of [[row, 'takeover'], [row, 'paused'], [row, 'optedOut'], [row, 'can_comment'],
      [access, 'appFeed'], [access, 'moderate'], [access, 'engagement'], [access, 'revoked'], [control, 'stop']] as const) {
      value[field] = !value[field];
      expect((await issue(revision)).receipt, field).toBeUndefined();
      value[field] = !value[field];
    }
    row.replies.push({ id: '123' });
    expect((await issue(revision)).message).toContain('بالفعل');
    row.replies.pop();
    await run('takeover');
    expect((await issue(revision)).message).toContain('يدويًا');
    expect(stand.trial.access.posts).toBe(0);
    env.FB_COMMENTS_USER_TOKEN = '';
    expect((await trialHealth(env))[0].warning).toContain('سجّل');
  });
});
