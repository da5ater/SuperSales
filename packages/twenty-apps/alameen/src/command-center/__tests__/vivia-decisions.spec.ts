import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { crm } from 'src/command-center/modules/crm.module';
import { vivia } from 'src/command-center/modules/vivia.module';
import { VIVIA_DECISIONS } from 'src/command-center/vivia/decisions';
import { buildQueue } from 'src/decisions/queue';

const NOW = new Date('2026-12-10T12:00:00Z');
const listing = (over: object) => ({ id: 'l1', name: 'شقة (عينة)', property: { propertyType: 'APARTMENT' }, askingPrice: { amountMicros: 3_000_000 * 1_000_000, currencyCode: 'EGP' }, listedAt: null, viviaProgress: 14 / 16, viviaMissing: ['PRICE', 'ROOMS'], ...over });
const apiOf = (rows: unknown[]) => ({ readAll: vi.fn(async () => rows) }) as unknown as Api;

describe('listing.notReady', () => {
  it('lists what is missing in the checklist\'s own Arabic, priced by the asking price, with nothing to approve', async () => {
    const api = apiOf([listing({}), listing({ id: 'l2', viviaProgress: null, viviaMissing: null, askingPrice: null })]);
    const [first, second] = await VIVIA_DECISIONS['listing.notReady'].read(api, NOW);

    expect(first).toMatchObject({ recordId: 'l1', line: 'عرض مش جاهز لفيفيا: ⁨شقة (عينة)⁩', detail: '14/16 · ناقص السعر · ناقص عدد الأوض', money: { amount: 3_000_000, currency: 'EGP' }, dueAt: null, open: { subject: 'listing', id: 'l1' } });
    expect(first.version).toBe('PRICE,ROOMS');
    expect(second).toMatchObject({ detail: 'لسه متراجعش', money: { amount: null }, version: 'unchecked' });
    expect(VIVIA_DECISIONS['listing.notReady'].approve).toBeNull();
  });
});

describe('two real modules in one queue', () => {
  it('ranks the CRM\'s and Vivia\'s decisions together and keeps each one\'s module', async () => {
    const notReady = await VIVIA_DECISIONS['listing.notReady'].read(apiOf([listing({})]), NOW);
    const followUp = { recordId: 'p1', version: 'v', line: 'متابعة', detail: null, money: { amount: 2_000_000, currency: 'EGP' }, dueAt: '2026-12-05T12:00:00Z', open: { subject: 'person' as const, id: 'p1' } };

    const { items } = buildQueue(
      [
        { module: vivia, type: 'listing.notReady', spec: VIVIA_DECISIONS['listing.notReady'], items: notReady },
        { module: crm, type: 'followUp.due', spec: crm.decisions['followUp.due'], items: [followUp] },
      ],
      [],
      NOW,
    );

    expect(items.map((entry) => [entry.module, entry.type])).toEqual([['crm', 'followUp.due'], ['vivia', 'listing.notReady']]);
    expect(items[1].approveLabel).toBeNull();
  });
});

it('suspends an old floor question on farmland and surfaces it again on an apartment', async () => {
  const property = { propertyType: 'AGRICULTURAL_LAND' };
  const row = { id: 'q', question: 'الدور كام؟', listing: { id: 'l', name: 'عرض', status: 'AVAILABLE', property } };
  const spec = VIVIA_DECISIONS['listing.question'];
  expect(await spec.read(apiOf([row]), NOW)).toEqual([]);
  property.propertyType = 'APARTMENT';
  expect(await spec.read(apiOf([row]), NOW)).toMatchObject([{ recordId: 'q' }]);
});

it('keeps two question records on one listing separate when one is answered', async () => {
  const topic = { id: 'q1', question: 'الدور؟', listing: { id: 'l1', name: 'شقة', property: { propertyType: 'APARTMENT' }, status: 'AVAILABLE' }, updatedAt: NOW.toISOString() };
  const other = { ...topic, id: 'q2', question: 'عدد الأوض؟' };
  const spec = VIVIA_DECISIONS['listing.question'];
  expect((await spec.read(apiOf([topic, other]), NOW)).map((item) => item.recordId)).toEqual(['q1', 'q2']);
  expect(await spec.read(apiOf([{ ...topic, answer: 'الأول' }, other]), NOW)).toMatchObject([{ recordId: 'q2', open: { id: 'l1' } }]);
});

it('keeps promises separate from answers and never projects private words or an inaccessible visit', async () => {
  const spec = VIVIA_DECISIONS['listing.question'];
  const row = { id: 'q1', question: 'private words', listing: { id: 'l1', name: 'شقة', property: { propertyType: 'APARTMENT' }, status: 'AVAILABLE' }, updatedAt: NOW.toISOString() };
  const resolved = { resolvedAt: NOW.toISOString() };
  const review = (waiters: object[]) => JSON.stringify({ waiters });
  const data = [
    { ...row, reviewState: review([resolved]) },
    { ...row, id: 'q2', answer: 'yes', reviewState: review([resolved, { person: 'private' }]) },
    { ...row, id: 'q3', reviewState: review([{ viewingId: 'gone', person: 'private' }]) },
  ];
  const result = await spec.read(apiOf(data), NOW);
  expect(result.map((r) => r.recordId)).toEqual(['q2']);
  expect(JSON.stringify(result)).not.toContain('private');
  expect(spec.visibleTo!({ canRead: () => true, canReadField: () => true, canUpdate: () => false, canUpdateField: () => false })).toBe(false);
});
