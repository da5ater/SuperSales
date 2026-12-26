import { randomUUID } from 'node:crypto';
import { type Book, type Change, type Command, type LogCall, cairoInstant, cheaper } from 'src/decisions/call-session';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import panel, { beginPanelRequest, ContextView } from 'src/front-components/buyer-context.front-component';
import { CallPanel } from 'src/front-components/call-panel';
import { uid, DEAL_VARIABLE, GROUP_POST, LISTING, LISTING_QUESTION, PERSON_B60, PROPERTY, PROPOSAL, SIGHTING, VIEWING, WISH } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { STANDARD } from 'src/make-it-ours/state';
import route, { type ContextAnswer } from 'src/logic-functions/buyer-context.logic-function';

const buyer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
vi.mock('twenty-sdk/front-component', () => ({
  useSelectedRecordIds: () => [buyer],
  useFrontComponentExecutionContext: (select: (context: { locale: string }) => string) => select({ locale: data.locale }),
}));

const name = { firstName: 'هالة', lastName: 'عينة' };
const property = { areaId: 'center', propertyType: 'APARTMENT', sizeM2: 120 };
const wish = {
  id: 'flat', buyer: { id: buyer, name }, status: 'ACTIVE', dealType: 'SALE', propertyTypes: ['APARTMENT'],
  budgetMin: egpMoney(1500000), budgetMax: egpMoney(2000000), paymentMode: 'CASH',
  wishAreas: { edges: ['center', 'army'].map((areaId) => ({ node: { areaId } })) },
};
const data = vi.hoisted(() => ({
  locale: 'ar-SA',
  rows: {} as Record<string, unknown[]>,
  gql: vi.fn(),
  writable: true,
  locked: new Set<string>(),
  reads: [] as string[],
  hidden: new Set<string>(),
}));
vi.mock('src/jobs/api', async (original) => ({
  ...(await original<typeof import('src/jobs/api')>()),
  createApi: () => ({
    gql: data.gql,
    createMany: async (kind: string, plural: string, [row]: { id: string }[]) => {
      if (kind === 'Call' || kind === 'Viewing' || kind === 'DealVariable') {
        const rows = data.rows[plural[0].toLowerCase() + plural.slice(1)] as { id: string }[];
        if (rows.some((saved) => saved.id === row.id)) throw new Error('A duplicate entry was detected');
        rows.push(row);
        return 1;
      }
      expect([kind, plural]).toEqual(['Proposal', 'Proposals']);
      if (data.rows.proposals.some((p) => (p as { id: string }).id === row.id)) throw new Error('A duplicate entry was detected');
      data.rows.proposals.push({ ...row, listing: data.rows.listings[0] });
      return 1;
    },
    updateByValueIds: async (kind: string, plural: string, changes: { id: string }[], patch: () => object, guard: string) => {
      expect([kind, plural]).toEqual(['Match', 'Matches']);
      expect(guard).toContain('status: { eq: NEW }');
      const match = data.rows.matches.find((m) => (m as { id: string }).id === changes[0].id);
      if (match) Object.assign(match, patch());
      return changes.map((c) => c.id);
    },
    readAll: async (plural: string, fields: string, filter: string) => {
      data.reads.push(`${plural} ${fields} ${filter}`);
      if (plural === 'viewings' && fields === 'id startsAt') return data.rows.viewings.filter((v) => (v as { status: string }).status !== 'CANCELLED');
      return data.rows[plural];
    },
    readWhereIn: async (plural: string, fields: string, field: string, ids: string[]) => {
      data.reads.push(`${plural} ${fields} ${field} ${ids.join(',')}`);
      return data.rows[plural].filter((r) => ids.includes((r as Record<string, string>)[field]));
    },
  }),
}));
vi.mock('src/roles/viewer', async (original) => ({
  ...(await original<typeof import('src/roles/viewer')>()),
  readViewerAccess: async () => ({ canRead: (object: string) => !data.hidden.has(object), canReadField: (_: string, field: string) => !data.hidden.has(field), canUpdateField: (_: string, field: string) => data.writable && !data.locked.has(field) }),
}));
const call = (recordId = buyer, scheduleSaleFollowUp = false, saleChange?: unknown) => route.config.handler({ body: { recordId, scheduleSaleFollowUp, saleChange } } as Parameters<typeof route.config.handler>[0]) as Promise<ContextAnswer>;
const view = async () => {
  const answer = await call();
  if (!answer.ok) throw new Error(answer.reason);
  return { ...answer.context, html: renderToStaticMarkup(createElement(ContextView, { context: answer.context, onSchedule: vi.fn(), onChangeSale: vi.fn(), onOffer: vi.fn() })) };
};

describe('customer tab', () => {
  it('sets RTL on the panel through the style forwarded by the remote renderer', () => {
    const html = renderToStaticMarkup(createElement(panel.config.component));
    expect(html).toMatch(/^<div[^>]*style="[^"]*direction:rtl/);
  });

  beforeEach(() => {
    data.locale = 'ar-SA';
    data.gql.mockReset();
    data.writable = true;
    data.reads = [];
    data.hidden.clear();
    data.locked.clear();
    const now = new Date().toISOString();
    const sighting = { seenAt: now, property, dealType: 'SALE', priceUnit: 'PER_M2', price: egpMoney(15000), posterId: null };
    const match = { wishId: 'flat', status: 'NEW' };
    const listing = { id: 'office', name: 'شقة المكتب', updatedAt: now, property, dealType: 'SALE', askingPrice: egpMoney(1800000), ownerId: null, status: 'AVAILABLE' };
    data.rows = {
      variables: [], deals: [], dealVariables: [], listingQuestions: [], viewings: [], groupPosts: [],
      people: [{ name, sellFirstLeadId: null, buyerStage: 'QUALIFIED', sellerStage: 'STARTED', moneyReadiness: 'MUST_SELL_FIRST' }],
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

  it('renders English controls without translating buyer, area or listing names', async () => {
    data.locale = 'en';
    const { html } = await view();
    expect(html).toContain('What is the buyer looking for?');
    expect(html).toContain('هالة');
    expect(html).toContain('وسط البلد');
    expect(html).toContain('شقة المكتب');
    expect(html).not.toContain('بيدوّر على إيه؟');
    expect(renderToStaticMarkup(createElement(panel.config.component))).toContain('direction:ltr');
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

  it('keeps the actual call summary, open question and upcoming site visit separate', async () => {
    Object.assign(data.rows.calls[0]!, { name: 'طلب تفاصيل المقدم' });
    const question = { id: 'q', askedById: buyer, question: 'فيه أسانسير؟', listing: { id: 'office', name: 'شقة المكتب' }, askedAt: new Date().toISOString() };
    data.rows.listingQuestions = [question, { ...question, question: 'answered', answer: 'yes' }, { ...question, question: 'private', listing: null }];
    data.rows.viewings = [{ id: 'booking', buyerId: buyer, status: 'BOOKED', startsAt: new Date(Date.now() + 86400000).toISOString() }];
    const { html, callsReason } = await view();
    for (const text of ['طلب تفاصيل المقدم', 'فيه أسانسير؟', 'معاينة محجوزة', 'سجّل عرض تاني']) expect(html).toContain(text);
    expect(html).not.toMatch(/private|answered|اتعرض عليها/);
    expect(callsReason).toContain('مفيش متابعة');
    expect(data.reads.find((r) => r.startsWith('listingQuestions'))).toContain(`askedById: { eq: "${buyer}" }`);
    expect(data.reads.find((r) => r.startsWith('viewings'))).toContain('status: { in: [BOOKED, CONFIRMED, DONE] }');
    data.hidden.add(LISTING_QUESTION.object);
    data.hidden.add(VIEWING.field.startsAt);
    data.reads = [];
    expect((await view()).html).not.toMatch(/أسانسير|معاينة محجوزة/);
    expect(data.reads.join(' ')).not.toMatch(/listingQuestions|viewings/);
  });

  it('projects only unresolved words from this person, even when the shared topic has an answer', async () => {
    const listing = { id: 'flat', name: 'شقة' };
    data.rows.listings.push({ ...listing, propertyId: 'home' });
    const visit = { id: 'visit', buyerId: buyer, propertyId: 'home', listingId: 'flat', status: 'DONE' };
    const waiters = [
      { person: buyer, words: ['سؤالي'], ownerName: 'private', token: 'secret' },
      { person: buyer, viewingId: 'visit', words: ['من المعاينة'] },
      { person: buyer, resolvedAt: 'yesterday', words: ['resolved'] },
      { person: 'someone', words: ['unrelated'] },
    ];
    const row = { id: 'topic', listing, question: 'another buyer', answer: 'shared answer', reviewState: JSON.stringify({ waiters }) };
    data.rows.listingQuestions = [row, { ...row, listing: null }, { ...row, reviewState: 'bad json' }];
    data.rows.viewings = [visit];
    const result = await view();
    expect(result.openQuestions).toMatchObject([{ id: 'topic', listingId: 'flat', listingName: 'شقة', question: 'سؤالي · من المعاينة',
      askedAt: null, propertyId: 'home', visits: [{ id: 'visit', status: 'DONE' }] }]);
    expect(JSON.stringify(result)).not.toMatch(/private|secret|resolved|unrelated|another buyer|shared answer|reviewState/);
    expect(result.viewing).toBeNull();
    for (const changed of [{ status: 'CANCELLED' }, { listingId: 'different' }, { buyerId: 'different' }, { propertyId: 'other' }]) {
      data.rows.viewings = [{ ...visit, ...changed }];
      expect((await view()).openQuestions[0].question).toBe('سؤالي');
    }
    data.rows.viewings = [visit];
    data.hidden.add(VIEWING.field.property);
    expect((await view()).openQuestions[0].question).toBe('سؤالي');
    data.hidden.add(LISTING_QUESTION.field.reviewState);
    data.reads = [];
    expect((await view()).openQuestions).toEqual([]);
    expect(data.reads.join(' ')).not.toContain('reviewState');
  });

  const handoff = () => {
    const person = (firstName: string) => ({ name: { firstName, lastName: '' } });
    const listing = { id: 'office', name: 'عرض 12' };
    data.rows.listings[0] = { ...data.rows.listings[0]!, ...listing, propertyId: 'home', property: { ...property, name: 'شقة الدور الخامس' },
      owner: person('المالك حسام'), sourcedBy: person('المصدر هاني') };
    data.rows.listingQuestions = [{ id: 'q', askedById: buyer, question: 'فيه تقسيط؟', listing }];
    const sighting = { id: 'group', propertyId: 'home', source: 'FACEBOOK_GROUP', poster: person('الناشر نادر'), createdBy: { name: 'المسجّل محمد' },
      seenAt: '2026-02-03T14:00:00Z', recordedAt: '2026-02-04T17:00:00Z', postUrl: { primaryLinkUrl: 'https://example.com/post' } };
    data.rows.sightings = [sighting, { ...sighting, id: 'wrong-source', source: 'OTHER_OFFICE' }, { ...sighting, id: 'wrong-home', propertyId: 'land' }, ...data.rows.sightings];
    data.rows.groupPosts = [{ id: 'original', sightingId: 'group', postedAt: '2026-02-02T12:00:00Z', authorLink: { primaryLinkUrl: 'https://example.com/author' } },
      { id: 'other-post', sightingId: 'wrong-home' }];
    const visit = { id: 'joint', listingId: 'office', propertyId: 'home', buyerId: buyer, status: 'BOOKED', startsAt: '2031-02-06T12:00:00Z' };
    data.rows.viewings = [visit, { ...visit, id: 'other-buyer', buyerId: 'other' }, { ...visit, id: 'other-listing', listingId: 'other' },
      { ...visit, id: 'other-property', propertyId: 'land' }];
    return { visit, sighting };
  };

  it('shows the same question and verified source links during a call, independently of matches or proposals', async () => {
    const { visit } = handoff();
    data.rows.matches = [];
    const { html, ...context } = await view();
    const callHtml = renderToStaticMarkup(createElement(CallPanel, { initial: context, recordId: buyer, onClose: vi.fn(), compare: () => null }));
    for (const panel of [html, callHtml]) {
      for (const path of ['/objects/companies', '/object/listing/office', '/object/property/home', '/object/viewing/joint', '/object/sighting/group',
        '/object/groupPost/original', 'https://example.com/post', 'https://example.com/author']) {
        expect(panel).toContain(`href="${path}" target="_blank" rel="noopener noreferrer"`);
      }
      for (const label of ['فيه تقسيط؟', 'شقة الدور الخامس', 'المصدر هاني', 'المالك حسام', 'الناشر نادر', 'المسجّل محمد', 'الحضور مش مسجّل']) expect(panel).toContain(label);
      expect(panel).not.toMatch(/other-buyer|other-property|other-listing|wrong-source|wrong-home|other-post|الحالة المسجّلة · اتعملت/);
    }
    expect(context.openQuestions[0].sightings).toMatchObject([{ seenAt: '2026-02-03T14:00:00Z', recordedAt: '2026-02-04T17:00:00Z',
      posts: [{ id: 'original', postedAt: '2026-02-02T12:00:00Z' }] }]);
    visit.status = 'DONE';
    expect((await view()).html).toContain('الحالة المسجّلة · اتعملت');
    expect(data.gql).not.toHaveBeenCalled();
  });

  it('reads question listings together and retains the property link when the property name is unavailable', async () => {
    handoff();
    data.rows.listingQuestions.push({ id: 'second', askedById: buyer, question: 'فيه غاز؟', listing: { id: 'other' } });
    data.rows.listings.push({ id: 'other', propertyId: 'second-home' });
    const { openQuestions } = await view();
    expect(openQuestions[1]).toMatchObject({ listingId: 'other', propertyId: 'second-home', propertyName: null, sightings: [], visits: [] });
    expect(data.reads.filter((r) => r.startsWith('listings ') && r.includes('sourcedBy'))).toEqual([expect.stringContaining('id office,other')]);
    data.hidden.add(LISTING.field.property);
    const hidden = await view();
    expect(hidden.openQuestions[0]).toMatchObject({ propertyId: null, propertyName: null, sightings: [], visits: [] });
  });

  it('keeps unknown authors, absent records and hidden fields distinct from who entered the observation', async () => {
    const { sighting } = handoff();
    sighting.postUrl.primaryLinkUrl = 'javascript:unsafe';
    sighting.poster.name.firstName = '';
    const { html } = await view();
    expect(html).toContain('اللي نزّل البوست · <bdi>مش معروف</bdi>');
    expect(html).toContain('المسجّل محمد');
    expect(html).not.toContain('javascript:');
    for (const field of [LISTING.field.owner, LISTING.field.sourcedBy, SIGHTING.field.poster, SIGHTING.field.createdBy,
      SIGHTING.field.recordedAt, GROUP_POST.field.authorLink]) data.hidden.add(field);
    data.reads = [];
    const partial = await view();
    expect(partial.html).toContain('/object/sighting/group');
    expect(JSON.stringify(partial)).not.toMatch(/المالك حسام|المصدر هاني|المسجّل محمد|example.com\/author|2026-02-04/);
    expect(partial.requests[0].matches.map((match) => match.id)).toEqual(['a', 'b', 'c']);
    expect(data.reads.filter((r) => /^(listingQuestions|listings|sightings|groupPosts) /.test(r)).join(' ')).not.toMatch(/owner \{|sourcedBy|poster \{|createdBy|recordedAt|authorLink/);
    data.hidden.add(GROUP_POST.object);
    expect((await view()).html).toContain('البوست الأصلي · مش معروف · اتنشر · مش معروف');
    data.hidden.add(SIGHTING.object);
    data.reads = [];
    data.hidden.add(STANDARD.company.object);
    const restricted = await view();
    expect(restricted.html).not.toContain('/objects/companies');
    expect(restricted.html).toContain('البوست الأصلي · مش معروف');
    expect(restricted.html).toContain('/object/listing/office');
    expect(JSON.stringify(restricted)).not.toMatch(/object\/sighting|object\/groupPost/);
    expect(data.reads.join(' ')).not.toMatch(/sightings|groupPosts/);
  });

  it('shows only applicable open questions and restores the original words when the type switches back', async () => {
    const listing = { id: 'offer', propertyId: 'home', property: { propertyType: 'APARTMENT' } };
    data.rows.listings.push(listing);
    const waiters = [{ person: buyer, viewingId: 'visit', words: ['عدد الأوض كام؟', 'المساحة كام؟'] }];
    data.rows.viewings = [{ id: 'visit', buyerId: buyer, propertyId: 'home', listingId: 'offer', status: 'DONE' }];
    data.rows.listingQuestions = [
      { id: 'direct', listing, askedById: buyer, question: 'الدور كام؟' },
      { id: 'visit', listing, question: 'تفاصيل', reviewState: JSON.stringify({ waiters }) },
    ];
    const words = async () => (await view()).openQuestions.map((q) => q.question);
    const original = ['الدور كام؟', 'عدد الأوض كام؟ · المساحة كام؟'];
    expect(await words()).toEqual(original);
    expect(data.reads.find((r) => r.startsWith('listingQuestions'))).toContain('property { propertyType }');
    listing.property.propertyType = 'AGRICULTURAL_LAND';
    expect(await words()).toEqual(['المساحة كام؟']);
    listing.property.propertyType = 'APARTMENT';
    expect(await words()).toEqual(original);
    data.hidden.add(PROPERTY.field.propertyType);
    data.reads = [];
    await view();
    expect(data.reads.find((r) => r.startsWith('listingQuestions'))).not.toContain('propertyType');
  });

  it('keeps older, undated and completed visits off the upcoming calendar', async () => {
    const booking = { id: 'visit', buyerId: buyer, status: 'CONFIRMED', startsAt: null };
    data.rows.viewings = [booking, { ...booking, startsAt: '2020-01-01T00:00:00Z' },
      { ...booking, status: 'DONE', startsAt: '2099-01-01T00:00:00Z' }];
    expect((await view()).viewing).toBeNull();
  });

  const matchId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const listingId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const prepare = () => {
    data.rows.proposals = [];
    Object.assign(data.rows.listings[0]!, { id: listingId });
    Object.assign(data.rows.matches[2]!, { id: matchId, listingId });
  };
  const record = (previous: unknown = null, overrides = {}) => route.config.handler({
    body: { recordId: buyer, offer: { matchId, listingId, previous }, ...overrides },
  } as Parameters<typeof route.config.handler>[0]);

  it('converges simultaneous saves and retries, then appends one deliberate repeat without changing the answer', async () => {
    prepare();
    expect((await view()).html.match(/اتعرض عليها/g)).toHaveLength(1);
    await Promise.all([record(), record()]);
    expect(data.rows.proposals).toHaveLength(1);
    expect(data.rows.matches[2]).toMatchObject({ status: 'OFFERED' });
    const first = (await view()).requests[0].matches[2].previous!;
    expect(first.outcome).toBe('WAITING');
    Object.assign(data.rows.proposals[0]!, { outcome: 'NOT_INTERESTED', note: 'السعر غالي', proposedAt: '2026-11-01T12:00:00Z' });
    expect(await record()).toMatchObject({ ok: false });
    expect(await record(first)).toMatchObject({ ok: false });
    const seen = (await view()).requests[0].matches[2].previous;
    await Promise.all([record(seen), record(seen)]);
    await record(seen);
    expect(data.rows.proposals).toHaveLength(2);
    expect((await view()).history).toMatchObject([{ outcome: 'WAITING' }, { outcome: 'NOT_INTERESTED', note: 'السعر غالي' }]);
    expect(data.gql).not.toHaveBeenCalled();
  });

  it('refuses stale, external, unavailable, mixed or unauthorized offer writes', async () => {
    prepare();
    expect(await record(null, { scheduleSaleFollowUp: true })).toMatchObject({ ok: false });
    expect(await record(null, { offer: { matchId, listingId: buyer, previous: null } })).toMatchObject({ ok: false });
    data.locked.add(PROPOSAL.field.outcome);
    expect(await record()).toMatchObject({ ok: false });
    expect((await view()).html).not.toContain('اتعرض عليها');
    data.locked.clear();
    Object.assign(data.rows.listings[0]!, { status: 'RESERVED' });
    expect(await record()).toMatchObject({ ok: false });
    Object.assign(data.rows.matches[2]!, { listingId: null, sightingId: 'one' });
    expect(await record()).toMatchObject({ ok: false });
    expect(data.rows.proposals).toEqual([]);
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

  it('distinguishes fit, an unrecorded offer and unknown funds', async () => {
    data.rows.proposals = [];
    data.rows.people = [{ name, moneyReadiness: null }];
    const { html } = await view();
    for (const label of ['المطابقة · مناسب للطلب', 'مفيش عرض مسجّل', 'الفلوس · مش معروفة']) expect(html).toContain(label);
    expect(html).not.toContain('سجّل متابعة');
  });

  it('opens the linked seller and never treats an inaccessible link as unknown', async () => {
    const person = { name, moneyReadiness: 'MUST_SELL_FIRST', sellFirstLeadId: 'adel' };
    data.rows.people = [{ ...person, sellFirstLead: { id: 'adel', name: { firstName: 'عادل', lastName: 'عينة' } } }];
    expect((await view()).html).toContain('عادل');
    data.rows.people = [person];
    const { html } = await view();
    expect(html).toContain('بيانات البائع مش متاحة');
    expect(html).not.toContain('سجّل متابعة');
  });

  const sellerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const change = { sellerId, readiness: 'MUST_SELL_FIRST', action: 'clear' };
  const link = (moneyReadiness: string | null) => {
    const person = { name, moneyReadiness, followUpAt: '2026-12-24T10:00:00Z', sellFirstLeadId: sellerId,
      sellFirstLead: { id: sellerId, name: { firstName: 'عادل', lastName: 'عينة' } } };
    data.rows.people = [person];
    return person;
  };

  it('accepts one rapid save, ignores stale clicks and allows refresh and retry after settlement', async () => {
    link(change.readiness);
    const displayed = { request: {}, answer: await call() };
    const ready = () => ({ saleChange: { ...change, action: 'ready' as const } });
    const saving = beginPanelRequest(displayed, displayed, ready());
    expect(saving).toEqual({ request: ready(), answer: null });
    expect(beginPanelRequest(saving, displayed, ready())).toBe(saving);
    expect(beginPanelRequest(saving, displayed, {})).toBe(saving);

    const failed = { request: saving.request, answer: { ok: false as const, reason: 'offline' } };
    expect(beginPanelRequest(failed, displayed, ready())).toBe(failed);
    const refreshing = beginPanelRequest(failed, failed, {});
    expect(refreshing).toEqual({ request: {}, answer: null });
    const refreshed = { request: refreshing.request, answer: await call() };
    expect(beginPanelRequest(refreshed, displayed, ready())).toBe(refreshed);
    const retry = beginPanelRequest(refreshed, refreshed, ready());
    expect(retry).toEqual({ request: ready(), answer: null });
    const settled = { request: retry.request, answer: await call() };
    expect(beginPanelRequest(settled, refreshed, ready())).toBe(settled);
    expect(beginPanelRequest(settled, settled, {})).toEqual({ request: {}, answer: null });
  });

  it.each(['clear', 'ready'])('guards %s by the displayed buyer, seller and readiness and retains the appointment', async (action) => {
    const person = link(change.readiness);
    const html = (await view()).html;
    expect(html).toContain('افصل البيعة بس');
    expect(html).toContain('الفلوس جاهزة · افصل البيعة');
    data.gql.mockImplementation((_, variables) => {
      data.rows.people = [{ ...person, ...variables.data, sellFirstLead: null }];
      return { updatePeople: [{ id: buyer }] };
    });
    const patch = action === 'ready' ? { sellFirstLeadId: null, moneyReadiness: 'READY' } : { sellFirstLeadId: null };
    expect(await call(buyer, false, { ...change, action })).toMatchObject({ context: { person: { ...person, ...patch, sellFirstLead: null } } });
    expect(data.gql).toHaveBeenCalledTimes(1);
    const [query, variables] = data.gql.mock.calls[0];
    expect(query).toContain('updatePeople(filter: $filter, data: $data)');
    const marker = variables.data.saleResolutionId;
    expect(marker).toMatch(/^[0-9a-f-]{36}$/);
    expect(variables.data).toEqual({ ...patch, saleResolutionId: marker });
    expect(variables.filter).toEqual({
      id: { eq: buyer }, deletedAt: { is: 'NULL' }, mergedIntoId: { is: 'NULL' },
      or: [
        { sellFirstLeadId: { eq: sellerId }, moneyReadiness: { eq: 'MUST_SELL_FIRST' } },
        { sellFirstLeadId: { is: 'NULL' }, moneyReadiness: { eq: action === 'ready' ? 'READY' : 'MUST_SELL_FIRST' }, saleResolutionId: { eq: marker } },
      ],
    });
    expect((await view()).html).not.toContain('افصل البيعة');
  });

  it.each(['clear', 'ready'])('allows only the winner of competing %s requests to reread its event, then permits a new relink', async (action) => {
    const person = link(change.readiness);
    const row: Record<string, unknown> = { ...person };
    const history: string[] = [];
    type Condition = Record<string, { eq?: string; is?: string }>;
    const matches = (branch: Condition) => Object.entries(branch).every(([field, rule]) =>
      row[field] === (rule.is === 'NULL' ? null : rule.eq));
    data.gql.mockImplementation(async (_, { filter, data: patch }) => {
      // Both callers observe the same before image. The second update rechecks the committed row.
      const eligible = () => filter.or.some(matches);
      expect(eligible()).toBe(true);
      await Promise.resolve();
      const won = eligible();
      if (won) Object.assign(row, patch);
      if (eligible()) history.push(patch.saleResolutionId);
      return { updatePeople: won ? [{ id: buyer }] : [] };
    });
    const request = { ...change, action, saleResolutionId: sellerId };
    const answers = await Promise.all([call(buyer, false, request), call(buyer, false, request)]);
    expect(answers.map((answer) => answer.ok).sort()).toEqual([false, true]);
    expect(history).toEqual([row.saleResolutionId]);
    expect(history[0]).not.toBe(request.saleResolutionId);
    Object.assign(row, person);
    expect(await call(buyer, false, request)).toMatchObject({ ok: true });
    expect(history).toHaveLength(2);
    expect(new Set(history).size).toBe(2);
  });

  it.each(['READY', null])('exposes a leftover link at %s and reports a concurrent edit', async (readiness) => {
    link(readiness);
    const { html } = await view();
    expect(html).toContain('لسه فيه بيعة');
    expect(html).toContain('عادل');
    expect(html).toContain('افصل البيعة بس');
    expect(html).not.toContain('الفلوس جاهزة · افصل البيعة');
    data.gql.mockResolvedValue({ updatePeople: [] });
    expect(await call(buyer, false, { ...change, readiness })).toMatchObject({ ok: false, reason: expect.stringContaining('اضغط تحديث') });
    for (const branch of data.gql.mock.calls[0][1].filter.or) expect(branch.moneyReadiness).toEqual(readiness ? { eq: 'READY' } : { is: 'NULL' });
  });

  it('rejects malformed, mixed and unauthorized actions before writing', async () => {
    link(change.readiness);
    for (const invalid of [null, {}, { ...change, action: 'delete' }, { ...change, readiness: 'bad' }, { ...change, sellerId: 'bad' }]) {
      expect(await call(buyer, false, invalid)).toMatchObject({ ok: false });
    }
    expect(await call(buyer, true, change)).toMatchObject({ ok: false });
    data.locked.add(PERSON_B60.moneyReadiness);
    expect((await view()).html).not.toContain('الفلوس جاهزة · افصل البيعة');
    expect(await call(buyer, false, { ...change, action: 'ready' })).toMatchObject({ ok: false });
    data.locked.clear();
    data.locked.add(PERSON_B60.sellFirstLead);
    expect((await view()).html).not.toContain('افصل البيعة');
    expect(await call(buyer, false, change)).toMatchObject({ ok: false });
    data.locked.clear();
    data.locked.add(PERSON_B60.saleResolutionId);
    expect((await view()).html).not.toContain('افصل البيعة');
    expect(await call(buyer, false, change)).toMatchObject({ ok: false });
    data.locked.clear();
    for (const field of [PERSON_B60.moneyReadiness, PERSON_B60.sellFirstLead, PERSON_B60.saleResolutionId]) {
      data.hidden.clear();
      data.hidden.add(field);
      expect(await call(buyer, false, change)).toMatchObject({ ok: false });
    }
    expect(data.gql).not.toHaveBeenCalled();
  });

  it('uses a single guarded appointment and reads back the winning date', async () => {
    expect((await view()).html).toContain('سجّل متابعة النهارده');
    expect(data.gql).not.toHaveBeenCalled();
    const followUpAt = '2026-12-24T10:00:00Z';
    data.gql.mockImplementation(() => {
      Object.assign(data.rows.people[0]!, { followUpAt });
      return { updatePeople: [] };
    });
    expect(await call(buyer, true)).toMatchObject({ context: { person: { followUpAt } } });
    const [mutation, variables] = data.gql.mock.calls[0];
    for (const guard of [buyer, 'moneyReadiness: { eq: MUST_SELL_FIRST }', 'sellFirstLeadId: { is: NULL }', 'followUpAt: { is: NULL }']) expect(mutation).toContain(guard);
    expect(variables).toEqual({ data: { followUpAt: expect.any(String) } });
    expect((await view()).html).not.toContain('سجّل متابعة');
  });

  it('denies restricted actions and omits hidden seller fields', async () => {
    data.writable = false;
    expect((await view()).html).not.toContain('سجّل متابعة');
    expect(await call(buyer, true)).toMatchObject({ ok: false });
    data.writable = true;
    data.hidden.add(PERSON_B60.sellFirstLead);
    data.reads = [];
    await view();
    expect(data.reads.join(' ')).not.toContain('sellFirstLead');
    expect(await call(buyer, true)).toMatchObject({ ok: false });
    expect(data.gql).not.toHaveBeenCalled();
  });

  it('propagates unavailable matches instead of reporting an empty list', async () => {
    Object.defineProperty(data.rows, 'matches', { get() { throw new Error('offline'); } });
    await expect(view()).rejects.toThrow('offline');
  });

  it('rejects invalid ids and denied reads without querying records', async () => {
    expect(await call('invalid')).toMatchObject({ ok: false });
    data.hidden.add(WISH.object);
    expect(await call()).toMatchObject({ ok: false });
    expect(data.reads).toEqual([]);
  });

  const command = (cmd: Command) => route.config.handler({ body: { recordId: buyer, command: cmd } } as Parameters<typeof route.config.handler>[0]) as Promise<ContextAnswer>;
  const log = (): LogCall => ({
    action: 'log', token: randomUUID(), calledAt: new Date().toISOString(), outcome: 'SPOKE', manualTakeover: true,
    intents: [{ wishId: 'flat', listingId: 'office', note: 'المصعد', stops: [] }, { wishId: 'shop', listingId: '', note: 'الواجهة', stops: [] }],
    objection: 'بعيد', next: 'راجع الشارع', callback: '', priorFollowUp: null,
  });

  it('saves the approved script once with the exact words and a same-buyer deal link', async () => {
    const key = 'sample';
    const variableId = uid('script.source.' + key);
    const versionId = randomUUID();
    const revision = randomUUID();
    const fields = {
      owner: 'Sample', sourceChannel: 'office', hypothesis: 'More visits', eligibility: 'Invited', guardrails: 'No payment',
      startsOn: '2020-01-01', endsOn: '2099-12-31', check_after: '2099-12-31', keep_rule: 'More', drop_rule: 'Less', script: 'Would you like to visit?',
    };
    const draft = { key, variableId, revision, fields, selected: { area: 'Test' }, conflicts: [], history: [], paused: false,
      approved: { versionId, fields, approvedAt: '2020-01-01T00:00:00.000Z' } };
    const publish = () => { data.rows.variables = [{ id: variableId, scriptDraft: JSON.stringify(draft), scriptRevision: revision }]; };
    publish();
    const dealId = randomUUID();
    const other = randomUUID();
    data.rows.deals = [{ id: dealId, name: 'Sample', buyerId: buyer }, { id: other, name: 'Elsewhere', buyerId: randomUUID() }];
    const script = { versionId, words: 'Can we meet?', whatsapp: 'Sample directions', dealId };
    const write = { ...log(), script };
    expect(await command({ ...write, script: { ...script, dealId: other } })).toMatchObject({ ok: false });
    expect(await command({ ...write, calledAt: new Date(0).toISOString() })).toMatchObject({ ok: false });
    expect(await command({ ...write, outcome: 'NO_ANSWER' })).toMatchObject({ ok: false });
    data.hidden.add(uid('call.scriptEvidence'));
    expect((await view()).scripts).toBeNull();
    expect(await command(write)).toMatchObject({ ok: false });
    data.hidden.clear();
    expect(data.rows.dealVariables).toHaveLength(0);
    expect(await command(write)).toMatchObject({ ok: true });
    expect(await command(write)).toMatchObject({ ok: true });
    expect(await command({ ...write, script: { ...script, words: 'Edited' } })).toMatchObject({ ok: false });
    const id = uid('manual-call.' + write.token);
    expect(data.rows.dealVariables).toEqual([expect.objectContaining({ dealId, variableId, name: expect.stringContaining(versionId) })]);
    draft.paused = true;
    fields.script = 'A new suggestion';
    publish();
    expect((await view()).scripts?.options).toEqual([]);
    expect(await command({ ...log(), script })).toMatchObject({ ok: false });
    data.rows.dealVariables = [];
    data.locked.add(DEAL_VARIABLE.field.name);
    expect(await command(write)).toMatchObject({ ok: false });
    data.locked.clear();
    expect(await command({ ...write, script: { ...script, whatsapp: 'Rewritten' } })).toMatchObject({ ok: false });
    expect(await command({ ...write, script: { ...script, versionId: randomUUID() } })).toMatchObject({ ok: false });
    expect(data.rows.dealVariables).toHaveLength(0);
    expect(await command(write)).toMatchObject({ ok: true });
    expect(data.rows.dealVariables).toEqual([expect.objectContaining({ dealId, variableId, name: expect.stringContaining(versionId) })]);
    const saved = data.rows.calls.filter((row) => (row as { id: string }).id === id);
    expect(saved).toHaveLength(1);
    expect(JSON.parse((saved[0] as { scriptEvidence: string }).scriptEvidence)).toEqual({
      assignmentId: id, buyerId: buyer, variableId, calledAt: write.calledAt, script: 'Would you like to visit?', ...script,
    });
  });

  it('distinguishes an explicit Vivia exchange from a later message, missed attempt and manual takeover', async () => {
    data.rows.calls = [{ channel: 'MESSENGER', calledAt: '2025-02-11', outcome: 'SPOKE', name: 'generic' }];
    expect((await view()).lastVivia).toBeNull();
    data.rows.calls.push({ channel: 'VIVIA', calledAt: '2025-02-10', outcome: 'SPOKE', name: 'recorded' },
      { channel: 'VIVIA', calledAt: '2025-02-12', outcome: 'NO_ANSWER', name: 'miss' });
    const write = log();
    expect(await command(write)).toMatchObject({ ok: true, context: { lastVivia: { name: 'recorded' }, lastTakeover: write.calledAt } });
    expect(await command(write)).toMatchObject({ ok: true });
    expect(await command({ ...write, manualTakeover: false })).toMatchObject({ ok: false });
    expect(await command({ ...write, next: 'different' })).toMatchObject({ ok: false });
    expect(data.rows.calls).toHaveLength(4);
    expect(data.rows.calls).toContainEqual(expect.objectContaining({ outcome: 'SPOKE', personId: buyer, manualTakeover: true, objections: ['OTHER'],
      name: expect.stringMatching(/office.*المصعد.*الواجهة.*بعيد.*راجع الشارع/) }));
  });

  it('keeps callbacks actionable and never converts a missed call into an appointment', async () => {
    const write = log();
    expect(await command({ ...write, outcome: 'NO_ANSWER', intents: [], manualTakeover: false })).toMatchObject({ ok: true });
    expect(data.rows.viewings).toHaveLength(0);
    expect(data.gql).not.toHaveBeenCalled();
    const callback = { ...log(), outcome: 'CALL_BACK' as const, callback: '2031-01-13T14:00' };
    data.gql.mockResolvedValueOnce({ updatePeople: [{ id: buyer }] });
    expect(await command(callback)).toMatchObject({ ok: true });
    expect(data.rows.calls).toContainEqual(expect.objectContaining({ callbackDueAt: '2031-01-13T12:00:00.000Z' }));
    expect(data.gql.mock.calls[0][1].data).toEqual({ followUpAt: '2031-01-13T12:00:00.000Z' });
    expect(cairoInstant('2031-02-30T11:00')).toBeNull();
    expect(await command({ ...log(), objection: 'س'.repeat(3001) })).toMatchObject({ ok: false });
    data.writable = false;
    expect(await command(log())).toMatchObject({ ok: false });
    expect(data.rows.calls).toHaveLength(3);
  });

  it('offers cheaper distinct properties only and rechecks every stop against the current wish', async () => {
    const { requests } = await view();
    const wish = requests[0];
    const office = { ...wish.matches[2], propertyId: 'home', total: 1800000 };
    const other = { ...office, listingId: 'cheaper', propertyId: 'second', total: 1700000 };
    expect(cheaper({ ...wish, matches: [other, { ...other, live: false }, { ...other, propertyId: 'home' },
      { ...other, fit: 'OVER_BUDGET' }, { ...other, proposal: 'NOT_INTERESTED' }, { ...other, listingId: null }] }, office)).toEqual([other]);
    expect(cheaper(wish, other)).toEqual([]);
    expect(await command({ ...log(), intents: [{ wishId: 'shop', listingId: 'office', stops: [], note: '' }] })).toMatchObject({ ok: false });
  });

  it('keeps one route after conflict, retries, changes and cancellation without recording payment', async () => {
    const realtorId = randomUUID();
    const partnerId = randomUUID();
    data.rows.people.push({ id: realtorId, name }, { id: partnerId, name });
    Object.assign(data.rows.listings[0]!, { propertyId: 'home' });
    const book: Book = { action: 'book', token: randomUUID(), realtorId, partnerId, time: '2031-01-13T14:00', agreement: '850',
      scope: 'الجولة', payer: 'المشتري', intent: { wishId: 'flat', note: 'المصعد', listingId: 'office', stops: ['office'], properties: { office: 'home' } } };
    data.rows.viewings.push({ id: 'other', status: 'CONFIRMED', startsAt: cairoInstant(book.time) });
    expect(await command(book)).toMatchObject({ ok: false, reason: expect.stringContaining('مشغول') });
    expect(await command({ ...book, time: '2031-01-13T12:00', intent: { ...book.intent, stops: ['one'] } })).toMatchObject({ ok: false });
    book.time = '2031-01-13T15:00';
    expect(await command({ ...book, intent: { ...book.intent, properties: { office: 'old-home' } } })).toMatchObject({ ok: false });
    expect(await command(book)).toMatchObject({ ok: true });
    expect(await command(book)).toMatchObject({ ok: true });
    expect(await command({ ...book, agreement: '950' })).toMatchObject({ ok: false });
    expect(data.rows.viewings).toHaveLength(2);
    const saved = data.rows.viewings[1] as { id: string; slotKey: string; tourRevision: string; status: string };
    expect(saved).toMatchObject({ buyerId: buyer, realtorId, partnerOperatorId: partnerId, propertyId: 'home', listingId: 'office', notes: expect.stringContaining('850') });
    expect(saved).not.toHaveProperty('viewingFee');
    const change = (): Change => ({ action: 'move', propertyId: 'home', listingId: 'office', id: saved.id, slotKey: saved.slotKey, status: saved.status, revision: saved.tourRevision, time: '2031-01-13T16:00' });
    const move = change();
    data.gql.mockImplementation(async (_, variables) => {
      expect(variables.filter.or[0].tourRevision.eq).toBe(saved.tourRevision);
      Object.assign(saved, variables.data);
      return { updateViewings: [{ id: saved.id }] };
    });
    expect(await command({ ...move, time: '2031-01-13T14:00' })).toMatchObject({ ok: false });
    expect(await command(move)).toMatchObject({ ok: true });
    expect(await command(move)).toMatchObject({ ok: true });
    expect(await command({ ...move, time: '2031-01-13T17:00' })).toMatchObject({ ok: false });
    const cancel = { ...change(), action: 'cancel' as const, time: '' };
    expect(await command(cancel)).toMatchObject({ ok: true });
    expect(await command(cancel)).toMatchObject({ ok: true });
    expect(await command(move)).toMatchObject({ ok: false });
    expect(saved).toMatchObject({ status: 'CANCELLED', slotKey: null });
    expect(data.gql).toHaveBeenCalledTimes(2);
  });
});
