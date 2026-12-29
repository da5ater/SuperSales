import { afterEach, expect, it, vi } from 'vitest';

import { uid } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { inbox } from 'src/marketing/inbox';
import type { InboxRequest } from 'src/marketing/inbox-contract';
import { releases } from 'src/marketing/releases';
import { NO_ACCESS } from 'src/roles/viewer';
import { answers, approvalWindow, prompts } from 'src/vivia/answer';

vi.mock('src/marketing/releases', () => ({ releases: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

const viewer = { canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
const campaignId = uid('downtown');
const version = 'a'.repeat(64);
const conversationId = 'downtown-1';
const target = { campaignId, version, conversationId };
const price = { campaignId, version, action: 'receive', simulated: true, event: 'message_created', conversation: { id: conversationId },
  account: 'test-page-268', post: 'post', id: 'price', content: 'بكام؟' } as const;

const fixture = () => {
  vi.stubEnv('RELEASE_TEST_SINK', 'recovery');
  vi.stubEnv('MEDIA_APPROVAL_KEY', 'ab'.repeat(32));
  const updatedAt = new Date().toISOString();
  const listing = { id: uid('flat'), name: 'وسط البلد', status: 'AVAILABLE', propertyId: uid('property'), property: { propertyType: 'APARTMENT', id: uid('property'), deletedAt: null },
    limitedReplies: `on:${uid('flat')}:${uid('property')}:11111111-1111-4111-8111-111111111111`,
    updatedAt, lastConfirmedAt: updatedAt, viviaReady: true, askingPrice: { amountMicros: '2000000000000', currencyCode: 'EGP' } };
  const card = { id: campaignId, listingId: listing.id, updatedAt, releaseRevision: 1, releasePlan: {} };
  vi.mocked(releases).mockImplementation(async () => ({ ok: true, changed: false, calendars: [{
    campaignId, name: 'وسط البلد', available: true, revision: card.releaseRevision, terms: '', reel: null, photos: [], cancellations: [],
    entries: [{ id: 'entry', channel: 'FACEBOOK_PAGE', account: price.account, copy: 'السعر المعلن: 2000000 جنيه', format: 'REEL',
      photoId: null, cairo: '', version, status: 'CONFIRMED', url: '/cut', receipt: { id: price.post, channel: 'FACEBOOK_PAGE',
        account: price.account, acceptedAt: updatedAt, link: null, version, publisher: 'postiz-test', campaignId, listingId: listing.id,
        mediaRevision: 1, cutId: 'cut', exportId: 'reel', sha256: 'digest' } }],
  }] }));
  const tables: Record<string, Record<string, unknown>[]> = {
    listings: [listing], marketingCampaigns: [card], people: [], viewings: [], listingQuestions: [], opsSwitches: [],
  };
  const api = createApi();
  api.readWhereIn = async <T>(table: string, fields: string, field: string, ids: readonly string[]) =>
    structuredClone(tables[table].filter((row) => ids.includes(String(row[field])))) as T[];
  api.readAll = async <T>(table: string) => structuredClone(tables[table]) as T[];
  api.createMany = async (_, plural, rows) => {
    tables[plural[0].toLowerCase() + plural.slice(1)].push(...rows);
    return rows.length;
  };
  api.updateByValue = async (_, plural, changes, data, guard) => {
    const row = tables[plural[0].toLowerCase() + plural.slice(1)].find(({ id }) => id === changes[0].id);
    if (!row || (plural === 'MarketingCampaigns' && !guard?.includes('releaseRevision: { eq: ' + card.releaseRevision + ' }'))) return 0;
    if (plural === 'Viewings' && row.status !== 'BOOKED') return 0;
    Object.assign(row, data(changes[0].value));
    return 1;
  };
  const run = (request: InboxRequest, actor = 'alice') => inbox(api, viewer, actor, request);
  return { tables, run, listing, api, card };
};

it('persists one simulated buyer and private waiter and reads attendance from the linked viewing', async () => {
  const { tables, run } = fixture();
  expect(await run(price)).toMatchObject({ updatedFrom: 1 });
  expect(await run(price)).not.toHaveProperty('updatedFrom');
  expect(await run(price)).toMatchObject({ ok: true, held: 0, threads: [{ turns: [{ reply: 'السعر المطلوب ٢٬٠٠٠٬٠٠٠ جنيه.' }] }] });
  expect(tables.people).toHaveLength(1);
  await run({ ...price, id: 'terms', content: prompts.terms });
  await run({ ...price, id: 'terms-2', content: ' ينفع تقسيط خمس سنين ؟ ' });
  expect(tables.listingQuestions).toHaveLength(1);
  expect(JSON.parse(String(tables.listingQuestions[0].reviewState)).waiters).toMatchObject([{ person: tables.people[0].id }]);
  expect(await run({ ...target, action: 'transfer' }, 'other')).toMatchObject({ threads: [{ status: 'TRANSFERRED', claimed: false }] });
  expect(await run({ ...target, action: 'book' })).toEqual({ ok: false, reason: 'conflict' });
  expect(await run({ ...target, action: 'claim' })).toMatchObject({ threads: [{ mine: true }] });
  expect(await run({ ...target, action: 'claim' }, 'other')).toEqual({ ok: false, reason: 'forbidden' });
  expect(await run({ ...target, action: 'book' }, 'other')).toEqual({ ok: false, reason: 'forbidden' });
  expect(await run({ ...target, action: 'book' })).toMatchObject({ held: 0, threads: [{ status: 'BOOKED' }] });
  expect(await run({ ...target, action: 'held' })).toMatchObject({ held: 1, threads: [{ status: 'HELD' }] });
  expect(await run({ ...target, action: 'no-show' })).toEqual({ ok: false, reason: 'conflict' });
  tables.viewings[0].buyerId = 'other';
  expect(await run({ ...target, action: 'list' })).toMatchObject({ held: 0, threads: [{ status: 'UNRESOLVED' }] });
});

it('does not save a stale answer if permission changes while creating a buyer', async () => {
  const { run, api, listing, card } = fixture();
  const create = api.createMany;
  api.createMany = async (...args) => {
    listing.limitedReplies = 'off:paused';
    return create(...args);
  };
  expect(await run(price)).toEqual({ ok: false, reason: 'conflict' });
  expect(card.releaseRevision).toBe(1);
  expect(await run(price)).toMatchObject({ threads: [{ status: 'UNANSWERED' }] });
});

it('rejects unauthorized, unlinked and tampered events and hides changed prices', async () => {
  const { run, api, listing, tables, card } = fixture();
  expect(await inbox(api, NO_ACCESS, 'alice', price)).toEqual({ ok: false, reason: 'forbidden' });
  expect(await run({ ...price, post: 'unknown' })).toEqual({ ok: false, reason: 'unresolved' });
  expect(tables.people).toHaveLength(0);
  await run(price);
  listing.askingPrice.amountMicros = '1000000';
  expect(await run({ ...target, action: 'list' })).toMatchObject({ threads: [{ status: 'UNANSWERED' }] });
  const result = await run({ ...price, id: 'changed' });
  expect(result).toMatchObject({ ok: true, threads: [{ status: 'UNANSWERED' }] });
  expect(JSON.stringify(result)).not.toContain('reply');
  card.releasePlan = { inbox: { threads: [], seal: 'forged' } };
  expect(await run(price)).toEqual({ ok: false, reason: 'conflict' });
  vi.stubEnv('RELEASE_TEST_SINK', '');
  expect(await run(price)).toEqual({ ok: false, reason: 'forbidden' });
});

it('reports the release revision even when a calendar read retires approval without a thread write', async () => {
  const { run, card } = fixture();
  const list = vi.mocked(releases).getMockImplementation();
  if (!list) throw new Error('Missing release fixture');
  vi.mocked(releases).mockImplementationOnce(async (...args) => {
    card.releaseRevision++;
    return { ...await list(...args), changed: true };
  });
  const reply = await run({ ...target, action: 'list' });
  expect(reply).toMatchObject({ ok: true, revision: 2, threads: [] });
  expect(reply).not.toHaveProperty('updatedFrom');
});

it.each(['withdrawn', 'expired', 'contradicted'])('rejects installment approval %s during buyer creation', async change => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const { run, api, listing, tables, card } = fixture();
    const id = uid('terms');
    const from = Date.now();
    tables.listingQuestions.push({
      id, listingId: listing.id, question: prompts.terms, answer: answers.terms.yes,
      answerApproval: JSON.stringify({ id, listingId: listing.id, propertyId: listing.propertyId,
        topic: 'terms', decision: 'yes', source: 'owner', from, until: from + approvalWindow }),
    });
    const create = api.createMany;
    api.createMany = async (...args) => {
      if (change === 'withdrawn') tables.listingQuestions[0].answerApproval = null;
      if (change === 'expired') vi.setSystemTime(from + approvalWindow);
      if (change === 'contradicted') Object.assign(listing, { installmentYears: 3 });
      return create(...args);
    };
    expect(await run({ ...price, id: 'terms', content: prompts.terms })).toEqual({ ok: false, reason: 'conflict' });
    expect(card.releaseRevision).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});
