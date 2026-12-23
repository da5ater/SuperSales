import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import panel, { ContextView } from 'src/front-components/buyer-context.front-component';
import { SIGHTING, WISH } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import route, { type ContextAnswer } from 'src/logic-functions/buyer-context.logic-function';

const buyer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
vi.mock('twenty-sdk/front-component', () => ({
  useSelectedRecordIds: () => [buyer],
}));

const name = { firstName: 'هالة', lastName: 'عينة' };
const property = { areaId: 'center', propertyType: 'APARTMENT', sizeM2: 120 };
const wish = {
  id: 'flat', buyer: { id: buyer, name }, status: 'ACTIVE', dealType: 'SALE', propertyTypes: ['APARTMENT'],
  budgetMin: egpMoney(1500000), budgetMax: egpMoney(2000000), paymentMode: 'CASH',
  wishAreas: { edges: ['center', 'army'].map((areaId) => ({ node: { areaId } })) },
};
const data = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  reads: [] as string[],
  hidden: new Set<string>(),
}));
vi.mock('src/jobs/api', async (original) => ({
  ...(await original<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string, fields: string, filter: string) => {
      data.reads.push(`${plural} ${fields} ${filter}`);
      return data.rows[plural];
    },
    readWhereIn: async (plural: string, fields: string, field: string, ids: string[]) => {
      data.reads.push(`${plural} ${fields} ${field} ${ids.join(',')}`);
      return data.rows[plural].filter((r) => ids.includes((r as { id: string }).id));
    },
  }),
}));
vi.mock('src/roles/viewer', async (original) => ({
  ...(await original<typeof import('src/roles/viewer')>()),
  readViewerAccess: async () => ({ canRead: (object: string) => !data.hidden.has(object), canReadField: () => true }),
}));
const call = (recordId = buyer) => route.config.handler({ body: { recordId } } as Parameters<typeof route.config.handler>[0]) as Promise<ContextAnswer>;
const view = async () => {
  const answer = await call();
  if (!answer.ok) throw new Error(answer.reason);
  return { ...answer.context, html: renderToStaticMarkup(createElement(ContextView, { context: answer.context })) };
};

describe('customer tab', () => {
  it('sets RTL on the panel through the style forwarded by the remote renderer', () => {
    const html = renderToStaticMarkup(createElement(panel.config.component));
    expect(html).toMatch(/^<div[^>]*style="[^"]*direction:rtl/);
  });

  beforeEach(() => {
    data.reads = [];
    data.hidden.clear();
    const now = new Date().toISOString();
    const sighting = { seenAt: now, property, dealType: 'SALE', priceUnit: 'PER_M2', price: egpMoney(15000), posterId: null };
    const match = { wishId: 'flat', status: 'NEW' };
    const listing = { id: 'office', name: 'شقة المكتب', updatedAt: now, property, dealType: 'SALE', askingPrice: egpMoney(1800000), ownerId: null, status: 'AVAILABLE' };
    data.rows = {
      people: [{ name, buyerStage: 'QUALIFIED', sellerStage: 'STARTED', moneyReadiness: 'MUST_SELL_FIRST' }],
      calls: [{ calledAt: now, channel: 'PHONE', outcome: 'CALL_BACK' }],
      wishes: [wish, { ...wish, id: 'shop', propertyTypes: ['SHOP'] }],
      areas: [{ id: 'center', name: 'وسط البلد' }, { id: 'army', name: 'شارع الجيش' }],
      listings: [listing],
      sightings: [{ ...sighting, id: 'one', source: 'OTHER_OFFICE', name: 'مكتب النور' }, { ...sighting, id: 'two', price: null }],
      matches: [
        { ...match, id: 'a', sightingId: 'one' }, { ...match, id: 'b', sightingId: 'two' },
        { ...match, id: 'c', listingId: 'office' }, { ...match, id: 'd', listingId: 'office', wishId: 'inactive' },
      ],
      proposals: [
        { id: 'p1', listing, outcome: 'WAITING', proposedAt: now },
        { id: 'p2', listing: { id: 'house', name: 'بيت' }, outcome: 'NOT_INTERESTED', proposedAt: now },
      ],
    };
  });

  it('keeps a buyer’s distinct requests separate and uses the actual offer even while the match is NEW', async () => {
    const { html, requests, history } = await view();
    expect(requests[0]).toMatchObject({ budgetMin: 1500000, budgetMax: 2000000, paymentMode: 'CASH' });
    expect(requests.map((r) => r.matches.map((m) => [m.total, m.fit, m.proposal]))).toEqual([
      [[1800000, 'EXACT', undefined], [null, 'PRICE_UNKNOWN', undefined], [1800000, 'EXACT', 'WAITING']], [],
    ]);
    expect(history).toHaveLength(2);
    for (const label of ['هالة', 'مشتري مؤهل', 'بايع اتواصل', 'وسط البلد أو شارع الجيش', 'كاش', 'لازم يبيع الأول', 'مكتب تاني', 'لسه مقترح', 'اتعرض ومستني رد', 'مش مهتم', 'نكلمه تاني']) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain('جه منين');
    for (const plural of ['wishes', 'matches', 'proposals']) expect(data.reads.find((r) => r.startsWith(plural))).toContain(`buyerId: { eq: "${buyer}" }`);
  });

  it('hides monthly rent when a matched office listing switches from sale to rent', async () => {
    Object.assign(data.rows.listings[0] as object, { dealType: 'RENT', askingPrice: egpMoney(9000) });
    const { requests, html } = await view();
    expect(requests[0].matches[2]).toMatchObject({ total: null, fit: null, proposal: 'WAITING' });
    expect(html).not.toContain((9000).toLocaleString('ar-EG'));
    expect(html).toContain('العرض للإيجار والطلب شراء');
  });

  it('hides sale prices on office and outside matches when the buyer switches to renting', async () => {
    data.rows.wishes = [{ ...wish, dealType: 'RENT', budgetMin: null, budgetMax: egpMoney(9000) }];
    const { requests, html } = await view();
    expect(requests[0].matches.map((m) => m.total)).toEqual([null, null, null]);
    expect(html).not.toContain((1800000).toLocaleString('ar-EG'));
    expect(html).toContain('العرض للبيع والطلب إيجار');
  });

  it('omits external matches, including ids and copied names, for a team seat', async () => {
    data.hidden.add(SIGHTING.object);
    const { html, requests } = await view();
    expect(requests[0].matches.map((m) => m.id)).toEqual(['c']);
    expect(data.reads.join(' ')).not.toContain('sighting');
    expect(data.reads.find((r) => r.startsWith('matches'))).toContain('listingId: { is: NOT_NULL }');
    expect(html).not.toContain('مكتب النور');
    expect(html).toContain('شقة المكتب');
  });

  it('checks the current price instead of trusting an obsolete fit, and keeps history without active requests', async () => {
    data.rows.wishes = [{ ...wish, budgetMax: egpMoney(1600000) }];
    expect((await view()).requests[0].matches[2].fit).toBeNull();
    data.rows.wishes = [];
    const { requests, history } = await view();
    expect(requests).toEqual([]);
    expect(history).toHaveLength(2);
  });

  it('keeps dated responses after deletion without showing draft or inaccessible listing data', async () => {
    const proposedAt = '2026-12-01T12:00:00Z';
    const missing = { listingId: null, listing: null, proposedAt, outcome: 'WAITING' };
    data.rows.proposals = [
      { ...missing, id: 'draft', name: '' },
      { ...missing, id: 'answered', outcome: 'INTERESTED', note: 'private details' },
      { ...missing, id: 'logged', name: 'copied listing' },
      { ...missing, id: 'inaccessible', listingId: 'hidden', outcome: 'NOT_INTERESTED' },
    ];
    const { history, html } = await view();
    expect(history).toMatchObject([
      { id: 'answered', proposedAt, outcome: 'INTERESTED' },
      { id: 'logged', proposedAt, outcome: 'WAITING' },
    ]);
    expect(html).toContain('العرض مش متاح');
    expect(JSON.stringify(history)).not.toMatch(/private details|copied listing|hidden/);
  });

  it('rejects invalid ids and denied reads without querying records', async () => {
    expect(await call('invalid')).toMatchObject({ ok: false });
    data.hidden.add(WISH.object);
    expect(await call()).toMatchObject({ ok: false });
    expect(data.reads).toEqual([]);
  });
});
