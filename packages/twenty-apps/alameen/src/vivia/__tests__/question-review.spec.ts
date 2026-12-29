import { describe, expect, it } from 'vitest';

import { VIEWING } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';
import { approvalWindow, type Board, type Command, prompts } from 'src/vivia/answer';
import { buildViviaContext } from 'src/vivia/context';
import { type InboundPolicy } from 'src/vivia/limited-replies';
import { inboundQuestion, questionReview, reviewerName } from 'src/vivia/question-review';

const now = new Date('2026-12-23T00:00:00Z');
const viewer = { canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
const policy: InboundPolicy = { direction: 'inbound', audience: 'direct', channelAllowed: true, consent: true, optedOut: false, humanTakeover: false, paused: false };
const owner = { id: 'workspace-user', name: 'محمود' };
const id = 'a1a00000-0000-4000-8000-000003000001';
const propertyId = 'flat';
const revision = `on:${id}:flat:11111111-1111-4111-8111-111111111111`;
type Row = { id: string; question: string; listingId: string; answer: string | null; reviewState?: string; answerApproval?: string; updatedAt: string };
function fixture() {
  const property = { propertyType: 'APARTMENT', deletedAt: null, id: propertyId, floor: null as number | null, rooms: 3, sizeM2: 90, area: {}, finishing: 'LUX', licenceStatus: 'LICENSED' };
  const listing = { id, propertyId, property, ownerId: 'owner', limitedReplies: revision, status: 'AVAILABLE', askingPrice: null,
    lastConfirmedAt: now.toISOString(), installmentYears: null as number | null };
  const rows: Row[] = ['gas', 'terms'].map((key, i) => ({
    id: 'a1a00000-0000-4000-8000-00001200000' + (i + 1), question: (key === 'gas' ? prompts.gas : prompts.terms) + ' (عينة)',
    answer: i === 0 ? 'أيوه، عداد غاز متركب' : null, listingId: id, updatedAt: now.toISOString(),
  }));
  const viewings = [{ id: 'visit', name: 'هالة', listingId: id, propertyId, buyerId: 'hala', status: 'DONE' }];
  const api: Parameters<typeof questionReview>[0] = {
    readAll: async <T>(table: string) => structuredClone(table === 'listings' ? [listing] : table === 'listingQuestions' ? rows : table === 'viewings' ? viewings : []) as T[],
    gql: async <T>() => structuredClone({ listing, medias: { edges: [] }, listingQuestions: { edges: rows.map((node) => ({ node })) } }) as T,
    createMany: async (singular, plural, values) => {
      expect([singular, plural]).toEqual(['ListingQuestion', 'ListingQuestions']);
      const q = values[0] as Row;
      rows.push({ ...q, updatedAt: now.toISOString() });
      return 1;
    },
    updateByValue: async (singular, plural, changes, data, guard) => {
      expect([singular, plural]).toEqual(['ListingQuestion', 'ListingQuestions']);
      const q = rows.find((item) => item.id === changes[0].id)!;
      expect(guard).toContain(`listingId: { eq: "${id}" }`);
      expect(guard).toContain(q.reviewState ? `reviewState: { eq: ${JSON.stringify(q.reviewState)} }`
        : 'or: [{ not: { reviewState: { is: NOT_NULL } } }, { reviewState: { in: [""] } }]');
      expect(guard).toContain(`and: [{ updatedAt: { gte: "${q.updatedAt}" } }, { updatedAt: { lt: "${new Date(Date.parse(q.updatedAt) + 1).toISOString()}" } }]`);
      Object.assign(q, data(changes[0].value));
      return 1;
    },
  };
  const run = async (cmd: Command, at = now) => {
    const result = await questionReview(api, viewer, owner.id, id, { revision, propertyId, conversation: 'أ', ...cmd }, () => at, owner.name);
    if ('error' in result) throw new Error(result.error);
    return result;
  };
  const ask = (words: string) => run({ op: 'ask', words });
  const inbound = (key: string, cmd: Parameters<typeof inboundQuestion>[5], hold: Partial<InboundPolicy> = {}) =>
    inboundQuestion(api, viewer, owner, id, { channel: 'test', conversationId: key, personId: 'person-' + key,
      messageId: 'message-' + key, policy: async () => ({ ...policy, ...hold }) }, cmd, () => now);
  const context = (at = now) => buildViviaContext({ listing, property, media: [], posts: [], questions: rows }, at);
  return { api, property, listing, rows, run, ask, inbound, context, viewings };
}

const target = (q: Board['rows'][number]) => ({ id: q.id, version: q.version });
const approve = { op: 'approve', decision: 'yes', source: 'owner', evidence: 'private number 01234567' } as const;
describe('listing questions', () => {
  it('assigns a blank-profile user by their workspace name only once', async () => {
    const { api, ask, rows } = fixture();
    const user = { firstName: '', lastName: '', workspaceMember: {
      userWorkspaceId: owner.id, name: { firstName: 'حساب', lastName: 'الاختبار' },
    } };
    expect(reviewerName(user, 'another-member')).toBe('');
    expect(reviewerName({ ...user, workspaceMember: null, firstName: 'Mona' }, owner.id)).toBe('Mona');
    const pending = await ask(prompts.floor);
    const accept = (name: string) => questionReview(api, viewer, owner.id, id, {
      op: 'accept', id: pending.pendingId, version: pending.pendingToken, revision, propertyId, conversation: 'أ',
    }, () => now, name);
    const result = await accept(reviewerName(user, owner.id));
    if ('error' in result) throw new Error(result.error);
    expect(result.rows.find(q => q.id === pending.pendingId)?.waiters).toEqual([
      expect.objectContaining({ owner: 'حساب الاختبار' }),
    ]);
    const saved = rows.find(q => q.id === pending.pendingId)!.reviewState!;
    expect(JSON.parse(saved).waiters[0]).toMatchObject({ owner: owner.id, ownerName: 'حساب الاختبار' });
    await accept('Changed name');
    expect(rows.find(q => q.id === pending.pendingId)?.reviewState).toBe(saved);
  });

  it('does not reuse hidden answers or open irrelevant follow-ups when a flat changes type', async () => {
    const { property, ask, context, rows, inbound, run } = fixture();
    Object.assign(property, { propertyType: 'AGRICULTURAL_LAND', floor: 0 });
    expect((await run({ op: 'read' })).rows.map((q) => q.topic)).toEqual(['terms']);
    expect(context().property).not.toHaveProperty('floor');
    expect(context().property).not.toHaveProperty('rooms');
    expect(context().property).not.toHaveProperty('finishing');
    await expect(ask(prompts.rooms)).rejects.toThrow();
    expect(await inbound('one', { op: 'ask', words: prompts.floor })).toBeNull();
    Object.assign(property, { propertyType: 'SHOP' });
    expect((await ask(prompts.floor)).reply).toBe('المحل أرضي.');
    await expect(ask(prompts.rooms)).rejects.toThrow();
    Object.assign(property, { propertyType: 'APARTMENT' });
    expect((await run({ op: 'read' })).rows.map((q) => q.topic)).toEqual(['gas', 'terms']);
    expect((await ask(prompts.rooms)).reply).toContain('3');
    expect((await ask(prompts.floor)).reply).toBe('الشقة أرضي.');
    expect(rows).toHaveLength(2);
  });

  it('distinguishes the prepared answers and keeps both out of public context', async () => {
    const { run, context, ask, rows } = fixture();
    const board = await run({ op: 'read' });
    expect(board.rows.map((q) => q.origin)).toEqual(['عينة مجهزة', 'عينة مجهزة']);
    expect(board.rows.map((q) => q.status)).toEqual(['إجابة غير موثقة', 'مستني إجابة']);
    expect(board.person).toBe('owner');
    expect(context().questions).toEqual([]);
    expect((await ask(prompts.gas)).pendingId).toBe(rows[0].id);
    expect((await ask(prompts.size)).reply).toContain('90');
    expect(rows).toHaveLength(2);
  });

  it('keeps one question with original words, independent waiters, repeat acceptance and verified manual resolution', async () => {
    const { inbound, rows, property, run } = fixture();
    for (const buyer of ['first', 'second', 'third']) {
      const result = await inbound(buyer, { op: 'ask', words: 'الدور كام?' });
      expect(result?.reply).toContain('الدور لسه مش متأكد');
      const accept = { op: 'accept', ...result!.pending! } as const;
      expect(await inbound(buyer, accept)).toBeTruthy();
      expect(await inbound(buyer, accept)).toBeTruthy();
    }
    expect(rows).toHaveLength(3);
    expect(rows[2].reviewState).toContain('message-third');
    const row = (await run({ op: 'read' })).rows[2];
    expect(row.waiters).toHaveLength(3);
    expect(row.waiters.every((w) => w.owner === owner.name && w.words[0] === 'الدور كام?')).toBe(true);
    const resolve = { op: 'resolve', ...target(row), conversation: row.waiters[0].conversation } as const;
    await expect(run(resolve)).rejects.toThrow();
    property.floor = 0;
    expect((await run(resolve)).rows[2].waiters.map((w) => w.resolution)).toEqual(['الشقة أرضي.', undefined, undefined]);
    expect((await inbound('third', { op: 'ask', words: prompts.floor }))?.reply).toBe('الشقة أرضي.');
  });

  it('accepts the first request after a later buyer and does not rewrite a repeated acceptance', async () => {
    const { inbound, rows, api } = fixture();
    const first = await inbound('first', { op: 'ask', words: prompts.floor });
    await inbound('second', { op: 'ask', words: prompts.floor });
    const accept = { op: 'accept', ...first!.pending! } as const;
    const update = api.updateByValue;
    let calls = 0;
    api.updateByValue = (...args) => ++calls === 1 ? Promise.resolve(0) : update(...args);
    expect(await inbound('first', accept)).toBeTruthy();
    const snapshot = rows[2].reviewState;
    expect(await inbound('first', accept)).toBeTruthy();
    expect(rows[2].reviewState).toBe(snapshot);
    expect(calls).toBe(2);
  });

  it('records a real office follow-up only against a completed viewing on this listing, with private resolution', async () => {
    const { run, viewings, rows, context, listing } = fixture();
    listing.limitedReplies = 'off';
    const cmd = { op: 'record', words: 'ينفع قطط؟', viewingId: 'visit', buyerId: 'hala' } as const;
    viewings[0].listingId = 'other';
    await expect(run(cmd)).rejects.toThrow();
    viewings[0].listingId = id;
    await run(cmd);
    const row = (await run(cmd)).rows[2];
    expect(row.waiters).toHaveLength(1);
    expect(row.waiters[0]).toMatchObject({ owner: owner.name, person: 'hala', viewingId: 'visit' });
    const close = { ...target(row), op: 'resolve', conversation: row.waiters[0].conversation, resolution: 'مسموح حسب العقد' } as const;
    await expect(run(close)).rejects.toThrow();
    await run({ ...close, evidence: 'بند ٣ في العقد' });
    expect((await run({ op: 'read' })).rows[2].waiters[0].resolution).toBe(close.resolution);
    expect(rows[2].reviewState).toContain('بند ٣');
    expect(context().questions).toEqual([]);
  });

  it('rejects a reassigned buyer and hides both the saved viewing and closure action without access', async () => {
    const { api, viewings, run } = fixture();
    const record = { op: 'record', words: 'فيه أسانسير؟', viewingId: 'visit', buyerId: 'hala' } as const;
    viewings[0].buyerId = 'someone-else';
    await expect(run(record)).rejects.toThrow();
    viewings[0].buyerId = 'hala';
    const row = (await run(record)).rows[2];
    const limited = { ...viewer, canRead: (object: string) => object !== VIEWING.object };
    const restricted = (cmd: Command) => questionReview(api, limited, owner.id, id, { ...cmd, propertyId }, () => now, owner.name);
    const result = await restricted({ op: 'read' });
    expect(result).toMatchObject({ buyers: [] });
    expect(JSON.stringify(result)).not.toMatch(/هالة|visit|hala/);
    expect(await restricted({ op: 'resolve', ...target(row), conversation: row.waiters[0].conversation,
      resolution: 'موجود', evidence: 'عقد ١٢٣' })).toHaveProperty('error');
    expect((await run({ op: 'read' })).rows[2].waiters[0].resolvedAt).toBeUndefined();
  });

  it('retains unfamiliar wording, deduplicates retries and cannot promote arbitrary text', async () => {
    const { ask, run, rows, context } = fixture();
    const words = 'ينفع أربي قطط؟ رقم خاص';
    await ask(words);
    const row = (await ask(words)).rows[2];
    expect(rows).toHaveLength(3);
    expect(row.waiters[0].words).toEqual([words]);
    await expect(run({ ...approve, ...target(row) })).rejects.toThrow();
    expect(context().questions).toEqual([]);
  });

  it.each(['withdraw', 'expire', 'conflict'] as const)('uses only sourced public terms until %s', async (op) => {
    const { ask, run, context, listing, rows, inbound } = fixture();
    const before = context().readiness;
    const row = (await ask(prompts.terms)).rows[1];
    await expect(run({ ...approve, ...target(row), evidence: '' })).rejects.toThrow();
    listing.installmentYears = 3;
    await expect(run({ ...approve, ...target(row) })).rejects.toThrow();
    listing.installmentYears = null;
    const board = await run({ ...approve, ...target(row) });
    expect(context().questions).toEqual([{ question: prompts.terms, answer: 'ينفع التقسيط على ٥ سنين.' }]);
    expect(context().readiness).toEqual(before);
    const direct = await inbound('one', { op: 'ask', words: prompts.terms });
    expect(direct?.reply).toBe(board.rows[1].publicAnswer);
    expect(JSON.stringify(direct)).not.toContain('private');
    expect(context(new Date(+now + approvalWindow)).questions).toEqual([]);
    listing.installmentYears = 2;
    expect(context().questions).toEqual([]);
    listing.installmentYears = null;
    rows[1].listingId = 'other';
    expect(context().questions).toEqual([]);
    rows[1].listingId = id;
    await run({ op, ...target(board.rows[1]) });
    await expect(run({ ...approve, ...target(row) })).rejects.toThrow();
    expect(context().questions).toEqual([]);
    expect((await ask(prompts.terms)).pendingId).toBe(row.id);
  });

  it.each<Partial<InboundPolicy>>([{ audience: 'group' }, { direction: 'outbound' }, { optedOut: true }, { consent: false },
    { humanTakeover: true }, { paused: true }, { channelAllowed: false }])('blocks %o before recording an inbound request', async (hold) => {
    const { inbound, rows } = fixture();
    expect(await inbound('one', { op: 'ask', words: prompts.floor }, hold)).toBeNull();
    expect(rows).toHaveLength(2);
  });

  it('samples the clock after policy and data reads when a term expires in flight', async () => {
    const { api, run } = fixture();
    const question = (await run({ op: 'read' })).rows[1];
    await run({ ...target(question), ...approve });
    let current = now;
    const response = await inboundQuestion(api, viewer, owner, id, {
      channel: 'test', personId: 'buyer', conversationId: 'thread', messageId: 'message',
      policy: async () => { current = new Date(+now + approvalWindow); return policy; },
    }, { op: 'ask', words: prompts.terms }, () => current);
    expect(response?.reply).toContain('لسه معنديش إجابة مؤكدة');
  });

  it('withholds an inbound response if a pause lands during a follow-up write', async () => {
    const { api, listing, inbound, rows } = fixture();
    const create = api.createMany;
    api.createMany = async (...args) => {
      const result = await create(...args);
      listing.limitedReplies = 'off:paused';
      return result;
    };
    expect(await inbound('one', { op: 'ask', words: prompts.floor })).toBeNull();
    expect(rows.filter(q => q.question === prompts.floor)).toHaveLength(1);
  });

  it('rejects non-operators, forged conversations, stale facts and revoked grants', async () => {
    const { api, run, listing, ask } = fixture();
    expect(await questionReview(api, NO_ACCESS, owner.id, id, { op: 'read' }, () => now, owner.name)).toHaveProperty('error');
    await expect(run({ op: 'ask', conversation: 'first', words: prompts.size })).rejects.toThrow();
    listing.lastConfirmedAt = '2001-01-01';
    await expect(ask(prompts.size)).rejects.toThrow();
    listing.lastConfirmedAt = now.toISOString();
    listing.limitedReplies = 'off';
    await expect(ask(prompts.size)).rejects.toThrow();
  });
});
