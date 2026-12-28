import { afterEach, expect, it, vi } from 'vitest';

import { DEAL_PAYMENT, uid } from 'src/ids';
import { createApi, egpMoney } from 'src/jobs/api';
import type { Enquiry } from 'src/marketing/enquiry';
import type { ReleaseReceipt } from 'src/marketing/release-contract';
import { type Acceptance, approveDelivery, deliver, type Entry, inboxSeal } from 'src/marketing/release-delivery';
import { results } from 'src/marketing/results';
import { type ResultsRequest, summarize } from 'src/marketing/results-contract';

const at = (day: number) => new Date(Date.UTC(2026, 9, day, 10)).toISOString();
const campaignId = uid('Downtown');
const listingId = uid('Flat');
const propertyId = uid('Property');
const viewer = { canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true };
const read = { action: 'results', campaignId } as const;
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

const fixture = () => {
  vi.stubEnv('MEDIA_APPROVAL_KEY', 'b'.repeat(64));
  vi.stubEnv('APPLICATION_ID', uid('marketing'));
  vi.stubEnv('RELEASE_TEST_SINK', 'recovery');
  vi.useFakeTimers().setSystemTime(new Date(at(1)));
  const threads: Enquiry[] = [];
  const plan = {
    entries: [] as Entry[], acceptances: [] as Acceptance[], inbox: { threads, seal: '' },
  };
  const sign = () => { plan.inbox.seal = inboxSeal(campaignId, threads) ?? ''; };
  const card = { id: campaignId, listingId, updatedAt: at(1), releaseRevision: 1, releasePlan: plan };
  const tables: Record<string, Record<string, unknown>[]> = {
    marketingCampaigns: [card], listings: [{ id: listingId, propertyId }], people: [], opsEvents: [], viewings: [], deals: [], dealPayments: [],
  };
  const api = createApi();
  api.readWhereIn = async <T>(table: string, _: string, field: string, ids: readonly string[]) =>
    structuredClone(tables[table].filter((row) => ids.includes(String(row[field])))) as T[];
  api.readAll = async <T>(table: string) => structuredClone(tables[table]) as T[];
  api.updateByValue = async (_, plural, changes, data, guard) => {
    if (plural !== 'MarketingCampaigns' || !guard?.includes('releaseRevision: { eq: ' + card.releaseRevision + ' }')) return 0;
    Object.assign(card, data(changes[0].value));
    return 1;
  };
  const release = (cutId: string, photo = false): ReleaseReceipt => {
    const version = cutId.toLowerCase().repeat(64);
    const entry: Entry = { id: uid(cutId), generation: 1, approval: null,
      slot: { account: 'test-page-268', channel: 'FACEBOOK_PAGE', copy: 'Flat', format: photo ? 'PHOTO' : 'REEL', photoId: photo ? uid('photo') : null, cairo: at(1) } };
    plan.entries.push(entry);
    approveDelivery(entry, { campaignId, listingId, version, cutId, account: entry.slot.account, channel: entry.slot.channel,
      mediaRevision: 1, exportId: uid('export' + cutId), sha256: 'abc' }, new Date(at(1)));
    for (const action of ['simulate', 'reconcile'] as const) {
      const approval = entry.approval;
      if (!approval || approval === 'STALE' || !('source' in approval)) throw Error('Missing delivery');
      deliver({ action, id: entry.id, version, campaignId, revision: 1 }, entry, approval, plan);
    }
    const { seal, ...receipt } = plan.acceptances[plan.acceptances.length - 1];
    expect(seal).toBeTruthy();
    return receipt;
  };
  const add = (receipt: ReleaseReceipt, i: number, held: boolean) => {
    const id = receipt.cutId + i;
    const buyerId = uid(id);
    const viewingId = uid('visit' + id);
    const link = { listingId, propertyId, buyerId };
    tables.people.push({ id: buyerId, name: { firstName: id } });
    threads.push({ conversationId: id, buyerId, receipt, turns: [{ messageId: id, receivedAt: at(2), repliedAt: at(2), words: 'Price?', reply: '10' }],
      ...(held ? { status: 'BOOKED', viewingId } as const : { status: 'ANSWERED' } as const) });
    tables.opsEvents.push({ id: uid('qualify' + id), eventType: 'crm.lead.stage_changed', subjectId: buyerId,
      payload: { v: 1, side: 'buyer', from: 'STARTED', to: 'QUALIFIED' }, occurredAt: at(3) });
    if (held) tables.viewings.push({ ...link, id: viewingId, startsAt: at(4), updatedAt: at(4), status: 'DONE' });
    if (id === 'B0') {
      tables.deals.push({ ...link, id: uid('sale'), stage: 'CLOSED', agreedAt: at(5) });
      tables.dealPayments.push({ id: uid('fee'), dealId: uid('sale'), paidAt: at(6), amount: egpMoney(40000), purpose: 'BUYER_COMMISSION' });
    }
  };
  const a = release('A');
  const b = release('B');
  for (let i = 0; i < 8; i++) add(a, i, i < 1);
  for (let i = 0; i < 19; i++) add(b, i, i < 6);
  sign();
  const run = async (request: ResultsRequest = read, now = at(35)) => {
    const reply = await results(api, viewer, request, new Date(now));
    if (!reply.ok) throw Error(reply.reason);
    return reply.results;
  };
  return { api, card, run, tables, a, b, threads, sign, release };
};

it('compares two Downtown cuts in one period and keeps the six viewing IDs after unrelated activity', async () => {
  const { run, tables, a, b, card } = fixture();
  const save = { campaignId, action: 'metrics', version: a.version, revision: 1, metrics: { source: 'Test', views: 50000 } } as const;
  await run(save);
  await run({ ...save, revision: 2, version: b.version, metrics: { source: 'Test', views: 8000, retention: 0 } });
  const before = await run();
  const [first, second] = before.cuts;
  expect(before).toMatchObject({ immature: false, startsOn: '2026-10-01', endsOn: '2026-10-30', unknown: 0 });
  expect(first.posts[0].observation?.metrics.views).toBe(50000);
  expect(second.posts[0].observation?.metrics).toMatchObject({ views: 8000, retention: 0 });
  expect(summarize(first.paths, 'qualified').value).toBe(8);
  expect(summarize(first.paths, 'held').value).toBe(1);
  expect(summarize(first.paths, 'closed').value).toBe(0);
  expect(summarize(second.paths, 'qualified').value).toBe(19);
  const held = summarize(second.paths, 'held');
  expect(held.denominator).toHaveLength(19);
  expect(held.rows.map(({ record }) => record.id).sort()).toEqual([0, 1, 2, 3, 4, 5].map((i) => uid('visitB' + i)).sort());
  expect(summarize(second.paths, 'closed').value).toBe(1);
  expect(summarize(second.paths, 'commission').value).toBe(40000);
  tables.opsEvents.push(tables.opsEvents[8]);
  tables.viewings.push({ ...tables.viewings[1], id: uid('unrelated'), listingId: uid('other') },
    { ...tables.viewings[1], id: uid('miss'), status: 'NO_SHOW' });
  tables.deals.push({ ...tables.deals[0], id: uid('open'), stage: 'AGREED' });
  tables.dealPayments.push({ ...tables.dealPayments[0], id: uid('deposit'), purpose: 'DEPOSIT' }, tables.dealPayments[0]);
  expect(await run()).toEqual(before);
  expect(card.releaseRevision).toBe(3);
  const removed = await run({ ...save, revision: 3, version: b.version, metrics: null });
  expect(removed.cuts[1].posts[0].observation).toBeUndefined();
  expect(removed.cuts[0].posts[0].observation?.metrics.views).toBe(50000);
});

it('excludes gaps, reverse ordering, another listing and a future, missing or missed viewing', async () => {
  const { run, tables, threads, sign } = fixture();
  delete threads[0].turns[0].receivedAt;
  sign();
  tables.opsEvents[8].listingId = uid('other');
  tables.opsEvents[9].occurredAt = at(1);
  tables.viewings[3].status = 'NO_SHOW';
  tables.viewings[4].startsAt = at(40);
  tables.viewings[5].propertyId = uid('other');
  tables.viewings.splice(6, 1);
  const report = await run(read, at(10));
  expect(report.immature).toBe(true);
  expect(report.cuts[0].gaps).toContainEqual({ step: 'enquiries', id: 'A0' });
  expect(summarize(report.cuts[1].paths, 'held').value).toBe(0);
  expect(summarize(report.cuts[1].paths, 'closed').value).toBe(0);
  expect(report.cuts[1].gaps.filter((gap) => gap.step === 'held')).toHaveLength(3);
  threads[0].buyerId = uid('tamper');
  const unsigned = await run();
  expect(unsigned.unknown).toBeGreaterThan(0);
  expect(unsigned.cuts.flatMap((cut) => cut.paths)).toHaveLength(0);
});

it('counts a merged buyer once and preserves two linked appointments and one fee as of the window', async () => {
  const { run, tables } = fixture();
  tables.people[0].mergedIntoId = uid('B0');
  tables.people[0].deletedAt = at(9);
  tables.dealPayments[0].amount = egpMoney(0);
  tables.dealPayments[0].receiptHistory = JSON.stringify([{ at: at(32), id: 'reverse', before: 40000, after: 0 }]);
  const report = await run();
  const paths = report.cuts.flatMap((cut) => cut.paths);
  expect(summarize(paths, 'qualified').value).toBe(26);
  expect(summarize(paths, 'held').value).toBe(7);
  expect(summarize(paths, 'closed').value).toBe(1);
  expect(summarize(paths, 'commission').value).toBe(40000);
  expect(paths.filter((row) => row.credit === 'assisted')).toHaveLength(1);
  expect(summarize((await run({ ...read, endsOn: '2026-11-03' })).cuts[1].paths, 'commission').value).toBe(0);
});

it('rejects restricted readers, stale edits, invalid periods and malformed manual metrics', async () => {
  const { api, a } = fixture();
  for (const hidden of [DEAL_PAYMENT.field.amount, 'e24b072a-d2f6-541e-b88e-7da046521e46']) {
    const limited = { ...viewer, canReadField: (_: string, id: string) => id !== hidden };
    expect(await results(api, limited, read)).toEqual({ ok: false, reason: 'forbidden' });
  }
  expect(await results(api, viewer, { ...read, startsOn: '2026-02-31' })).toEqual({ ok: false, reason: 'invalid' });
  const request = { action: 'metrics', campaignId, version: a.version, revision: 1, metrics: { source: 'Test', views: -1 } } as const;
  expect(await results(api, viewer, request)).toEqual({ ok: false, reason: 'invalid' });
  expect(await results(api, viewer, { ...request, revision: 2, metrics: null })).toEqual({ ok: false, reason: 'conflict' });
});

it('requires dated replies and shows inferred credit beside directly linked visits', async () => {
  const { run, threads, sign } = fixture();
  const { paths } = (await run()).cuts[1];
  expect(summarize(paths, 'qualified').rows.every((row) => !row.direct)).toBe(true);
  expect(summarize(paths, 'held').rows.every((row) => row.direct)).toBe(true);
  expect(summarize(paths, 'closed').rows[0].direct).toBe(false);
  delete threads[8].turns[0].repliedAt;
  threads[9].turns[0].repliedAt = at(1);
  sign();
  const cut = (await run()).cuts[1];
  expect(cut.gaps.filter((gap) => gap.step === 'replies')).toHaveLength(2);
  expect(summarize(cut.paths, 'closed').value).toBe(0);
});

it('does not mark a reel uncertain when another confirmed post is a photo', async () => {
  const { run, release, threads, sign } = fixture();
  const before = await run();
  threads.push({ ...threads[0], receipt: release('C', true), conversationId: 'photo' });
  sign();
  expect(await run()).toEqual(before);
});

it.each([
  ['crm.viewing.created', 4, 5, 0],
  ['crm.viewing.status', 14, 5, 0],
  ['crm.viewing.status', 8, 6, 0],
  ['crm.viewing.created', 6, 6, 1],
] as const)('orders an October 5 visit by %s on October %i', async (eventType, day, held, closed) => {
  const { run, tables } = fixture();
  const visit = tables.viewings[1];
  Object.assign(visit, { startsAt: at(5), updatedAt: at(15) });
  tables.deals[0].agreedAt = at(7);
  tables.dealPayments[0].paidAt = at(9);
  tables.opsEvents.push({ id: uid('done'), eventType, subjectId: visit.buyerId, occurredAt: at(day),
    payload: { v: 1, viewingId: visit.id, buyerId: visit.buyerId, startsAt: at(5), statusChanged: true, status: 'DONE' } });
  tables.opsEvents.push(tables.opsEvents[tables.opsEvents.length - 1]);
  const cut = (await run({ ...read, endsOn: '2026-10-12' }, at(20))).cuts[1];
  expect(summarize(cut.paths, 'held').value).toBe(held);
  expect(cut.paths.find((row) => row.buyerId === visit.buyerId)?.records.held[0]?.at).toBe(held === 6 ? at(day) : undefined);
  expect(summarize(cut.paths, 'closed').value).toBe(closed);
  expect(summarize(cut.paths, 'commission').value).toBe(closed * 40000);
});

it('requires the current appointment and buyer, or a plausible last edit without journal evidence', async () => {
  const { run, tables } = fixture();
  tables.viewings[1].updatedAt = at(3);
  tables.viewings[2].updatedAt = null;
  for (const i of [3, 4, 5]) {
    const visit = tables.viewings[i];
    tables.opsEvents.push({ id: uid('held' + i), eventType: 'crm.viewing.created', subjectId: visit.buyerId, occurredAt: at(6),
      propertyId: i === 5 ? uid('other') : propertyId,
      payload: { v: 1, viewingId: visit.id, buyerId: i === 3 ? uid('B0') : visit.buyerId, startsAt: i === 4 ? at(5) : at(4), status: 'DONE' } });
  }
  const cut = (await run()).cuts[1];
  expect(summarize(cut.paths, 'held').rows.map(({ record }) => record.id)).toEqual([uid('visitB5')]);
  expect(cut.gaps.filter((gap) => gap.step === 'held')).toHaveLength(5);
});

it('counts a morning correction to a noon date-picker receipt on the same Cairo day', async () => {
  const { run, tables } = fixture();
  tables.deals[0].agreedAt = at(7);
  const payment = tables.dealPayments[0];
  const correction = { id: 'correct', at: '2026-10-08T08:00:00.000Z', before: 40000, after: 35000 };
  payment.paidAt = '2026-10-08T12:00:00.000Z';
  payment.amount = egpMoney(35000);
  payment.receiptHistory = JSON.stringify([correction]);
  const collected = async () => summarize((await run({ ...read, endsOn: '2026-10-12' }, at(20))).cuts[1].paths, 'commission').value;
  expect(await collected()).toBe(35000);
  expect(summarize((await run(read, at(8))).cuts[1].paths, 'commission').value).toBe(35000);
  payment.paidAt = at(8);
  expect(await collected()).toBe(0);
  payment.paidAt = '2026-10-09T12:00:00.000Z';
  expect(await collected()).toBe(0);
});
