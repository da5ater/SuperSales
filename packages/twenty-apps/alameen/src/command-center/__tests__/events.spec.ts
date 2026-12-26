import { describe, expect, it, vi } from 'vitest';

import { type EventKey, type PayloadOf } from 'src/command-center/contract';
import {
  leadStageChanged,
  listingCreated,
  listingPriceChanged,
  listingsAged,
  matchesCreated,
  personCreated,
  type PersonRecord,
  type RecordEvent,
  saleChanged,
  type ViewingRecord,
  viewingStatus,
  wishCreated,
} from 'src/command-center/crm/events';
import { emit, type OpsEventRow } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { crmEvent, MODULES } from 'src/command-center/registry';
import { createApi } from 'src/jobs/api';
import leadChanges from 'src/logic-functions/crm-lead-stage-changed.logic-function';

vi.mock('src/jobs/api', async (original) => ({ ...(await original<typeof import('src/jobs/api')>()), createApi: vi.fn() }));

const ARABIC = /\p{Script=Arabic}/u;
const PERSON_ID = 'a1a00000-0000-4000-8000-000006000004';
const LISTING_ID = 'a1a00000-0000-4000-8000-000003000001';

// A Twenty holding opsEvent rows by id, refusing a create that repeats one with its duplicate-entry error.
const twenty = () => {
  const rows = new Map<string, OpsEventRow>();
  const creates: number[] = [];
  const api = {
    createMany: async (_singular: string, _plural: string, data: readonly OpsEventRow[]) => {
      if (data.some((r) => rows.has(r.id))) throw new Error('GraphQL graphql 200: [{"message":"A duplicate entry was detected"}]');
      creates.push(data.length);
      for (const r of data) rows.set(r.id, r);
      return data.length;
    },
    readWhereIn: async (_plural: string, _fields: string, _field: string, ids: readonly string[]) => ids.filter((id) => rows.has(id)).map((id) => ({ id })),
  };
  return { api: api as unknown as ReturnType<typeof createApi>, rows, creates };
};

const person = (over: Partial<PersonRecord> = {}): PersonRecord => ({
  name: { firstName: 'هالة', lastName: '(عينة)' },
  buyerStage: 'QUALIFIED',
  sellerStage: null,
  sellFirstLeadId: null,
  moneyReadiness: 'MUST_SELL_FIRST',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  ...over,
});
const stageEdit = (before: Partial<PersonRecord>, after: Partial<PersonRecord>): RecordEvent<PersonRecord> => ({
  recordId: PERSON_ID,
  workspaceMemberId: '20202020-0000-4000-8000-000000000001',
  properties: { before: person(before), after: person(after) },
});
const listing = (amount: number | null, currency = 'EGP') => ({
  name: 'Delta Homes (عينة)',
  askingPrice: { amountMicros: amount === null ? null : amount * 1_000_000, currencyCode: currency },
  propertyId: 'a1a00000-0000-4000-8000-000002000001',
  ownerId: PERSON_ID,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
});

// One sample payload per declared event: a new event fails here until it has one, and so a line to check.
const SAMPLES: { [K in EventKey<typeof crm>]: PayloadOf<typeof crm, K> } = {
  'buyer.priority': { v: 1, name: 'اختيار اليوم', by: 'عينة', hot: true, reason: 'مراجعة' },
  'buyer.snapshot': { v: 1, name: 'مقارنة المشترين', by: 'عينة', buyers: [] },
  'viewing.created': { v: 1, name: 'معاينة', viewingId: 'a', statusChanged: true, startsAt: '2026-12-10T09:00:00.000Z', status: 'BOOKED' },
  'viewing.status': { v: 1, name: 'معاينة', viewingId: 'a', statusChanged: true, startsAt: '2026-12-10T09:00:00.000Z', status: 'DONE' },
  'person.created': { v: 1, name: 'هالة (عينة)' },
  'lead.stage_changed': { v: 1, name: 'هالة (عينة)', side: 'buyer', from: 'QUALIFIED', to: 'VIEWING' },
  'lead.sale_changed': {
    v: 1, name: 'هالة (عينة)',
    from: { sellerId: 'a', sellerName: 'عادل', readiness: 'MUST_SELL_FIRST' },
    to: { sellerId: null, sellerName: '', readiness: 'READY' },
  },
  'listing.created': { v: 1, name: 'شقة وسط البلد (عينة)', askingPrice: { amount: 1_500_000, currency: 'EGP' } },
  'listing.price_changed': { v: 1, name: 'Delta Homes (عينة)', from: { amount: 1_500_000, currency: 'EGP' }, to: { amount: null, currency: 'EGP' } },
  'wish.created': { v: 1, name: 'طلب هالة (عينة)' },
  'match.created': { v: 1, name: 'هالة (عينة) ← شقة وسط البلد (عينة)', fit: 'EXACT' },
  'listing.unconfirmed': { v: 1, name: 'شقة وسط البلد (عينة)' },
  'listing.withdrawn': { v: 1, name: 'شقة وسط البلد (عينة)' },
  'lead.reminded': { v: 1, name: 'هالة (عينة)', side: 'buyer', stage: 'STARTED', step: 'nudge', reason: 'quiet', silentDays: 2 },
  'lead.first_reply': { v: 1, name: 'هالة (عينة)', minutes: 3, kept: true },
  'person.merged': {
    v: 1,
    name: 'هالة (عينة)',
    duplicateId: '7f000000-0000-4000-8000-000000000002',
    duplicateName: 'Hala',
    conflicts: [{ field: 'city', keeperValue: 'دسوق', value: 'طنطا' }],
  },
};

describe('the module contract', () => {
  it('keeps each event at its version: a payload change shows here with its bump', () => {
    expect(Object.fromEntries(MODULES.flatMap((m) => Object.entries(m.events).map(([key, spec]) => [`${m.id}.${key}`, spec.version])))).toMatchInlineSnapshot(`
      {
        "crm.buyer.priority": 1,
        "crm.buyer.snapshot": 1,
        "crm.lead.first_reply": 1,
        "crm.lead.reminded": 1,
        "crm.lead.sale_changed": 1,
        "crm.lead.stage_changed": 1,
        "crm.listing.created": 1,
        "crm.listing.price_changed": 1,
        "crm.listing.unconfirmed": 1,
        "crm.listing.withdrawn": 1,
        "crm.match.created": 1,
        "crm.person.created": 1,
        "crm.person.merged": 1,
        "crm.viewing.created": 1,
        "crm.viewing.status": 1,
        "crm.wish.created": 1,
        "realtor.asked": 1,
        "realtor.intake": 1,
        "realtor.listed": 1,
        "realtor.nudged": 1,
      }
    `);
  });

  it('leaves the name out of a line when the record had none yet (made with New in the UI, named after)', () => {
    for (const [key, payload] of Object.entries(SAMPLES)) {
      const line = crm.events[key as EventKey<typeof crm>].line({ ...payload, name: '' } as never);
      expect(line, key).toMatch(ARABIC);
      expect(line, key).not.toMatch(/[:⁨⁩]\s*$|⁨⁩/);
    }
    expect(crm.events['person.created'].line({ v: 1, name: '' })).toBe('عميل جديد');
    expect(crm.events['person.created'].line({ v: 1, name: '  ' })).toBe('عميل جديد');
  });

  it('renders every event as an Arabic line with the name kept whole', () => {
    for (const [key, payload] of Object.entries(SAMPLES)) {
      const line = crm.events[key as EventKey<typeof crm>].line(payload as never);
      expect(line, key).toMatch(ARABIC);
      expect(line, key).toContain(`⁨${payload.name}⁩`);
    }
    expect(crm.events['lead.stage_changed'].line(SAMPLES['lead.stage_changed'])).toBe('مشتري اتنقل من مؤهل لـ معاينة: ⁨هالة (عينة)⁩');
    expect(crm.events['person.merged'].line(SAMPLES['person.merged'])).toBe('اتدمج فيه ⁨Hala⁩ (نفس الرقم)، 1 قيمة مختلفة في الملاحظة: ⁨هالة (عينة)⁩');
    expect(crm.events['listing.price_changed'].line(SAMPLES['listing.price_changed'])).toBe(
      'سعر العرض اتغير من 1,500,000 ج لـ من غير سعر: ⁨Delta Homes (عينة)⁩',
    );
  });

  it('refuses a payload whose version is not the declared one', () => {
    const at = { subjectId: PERSON_ID, occurredAt: new Date() };
    expect(() => crmEvent('person.created', { ...at, payload: { v: 2 as 1, name: 'x' } })).toThrow('payload v2, declared v1');
  });
});

describe('CRM events from triggers', () => {
  it('records the prior status and appointment on viewing updates only', () => {
    const before = { buyerId: 'one', status: 'CONFIRMED', startsAt: '2026-12-05', createdAt: '2026-12-01', updatedAt: '2026-12-01' };
    const after = { ...before, status: 'BOOKED', startsAt: '2026-12-06', updatedAt: '2026-12-02' };
    const [created] = viewingStatus({ recordId: 'visit', properties: { after: before } });
    const [moved] = viewingStatus({ recordId: 'visit', properties: { before, after } });
    expect(created.payload).not.toHaveProperty('previousStatus');
    expect(created.payload).not.toHaveProperty('previousStartsAt');
    expect(moved.payload).toMatchObject({
      previousStatus: 'CONFIRMED', previousStartsAt: '2026-12-05', status: 'BOOKED', startsAt: '2026-12-06',
    });
  });

  it('records the previous buyer only when the viewing changes hands, including an empty buyer', () => {
    const before = { buyerId: 'old', status: 'DONE', startsAt: '2026-12-01', createdAt: '2026-12-01', updatedAt: '2026-12-01' };
    const after = { ...before, buyerId: 'new', updatedAt: '2026-12-02' };
    const empty = { ...before, buyerId: null };
    const payload = (properties: RecordEvent<ViewingRecord>['properties']) =>
      viewingStatus({ recordId: 'visit', properties })[0].payload;
    expect(payload({ before, after })).toMatchObject({ previousBuyerId: 'old', buyerId: 'new', statusChanged: false });
    expect(payload({ before: empty, after })).toMatchObject({ previousBuyerId: null, buyerId: 'new' });
    expect(payload({ before, after: empty })).toMatchObject({ previousBuyerId: 'old', buyerId: null });
    expect(payload({ after })).not.toHaveProperty('previousBuyerId');
    expect(payload({ before, after: { ...before, startsAt: null } })).not.toHaveProperty('previousBuyerId');
  });

  it('listens for the native relation diff and records a combined sale and stage edit through the existing trigger', async () => {
    expect(leadChanges.config.databaseEventTriggerSettings).toEqual({
      eventName: 'person.updated', updatedFields: ['buyerStage', 'sellerStage', 'sellFirstLead', 'moneyReadiness'],
    });
    const { api, rows } = twenty();
    vi.mocked(createApi).mockReturnValue(api);
    const edit = stageEdit({ sellFirstLeadId: PERSON_ID }, { buyerStage: 'DEAL', moneyReadiness: 'READY' });
    await leadChanges.config.handler(edit as Parameters<typeof leadChanges.config.handler>[0]);
    expect([...rows.values()].map((row) => row.eventType)).toEqual(['crm.lead.stage_changed', 'crm.lead.sale_changed']);
    expect([...rows.values()][1].name).toContain(PERSON_ID);
  });

  it('keeps rapid seller changes, clear, relink and cash as distinct events even on replay', async () => {
    const { api, rows } = twenty();
    const sellers = ['عادل', 'حسن'].map((firstName, i) => ({ id: i ? 'b' : 'a', name: { firstName, lastName: null } }));
    const ids = [null, 'a', 'b', null, 'a', null];
    const edits = ids.slice(1).flatMap((id, index) => saleChanged(stageEdit(
      { sellFirstLeadId: ids[index] },
      { sellFirstLeadId: id, updatedAt: `2026-12-10T09:00:0${index}.000Z`, moneyReadiness: index === 4 ? 'READY' : 'MUST_SELL_FIRST' },
    ), sellers));
    await emit(api, edits);
    await emit(api, edits);
    expect(rows.size).toBe(5);
    for (const [index, row] of [...rows.values()].entries()) {
      expect(row).toMatchObject({
        eventType: 'crm.lead.sale_changed', personId: PERSON_ID, actorId: '20202020-0000-4000-8000-000000000001',
        payload: { from: { sellerId: ids[index] }, to: { sellerId: ids[index + 1], readiness: index === 4 ? 'READY' : 'MUST_SELL_FIRST' } },
      });
    }
    expect(edits[1].name).toMatch(/عادل.*حسن/);
    expect(edits[4].name).toMatch(/عادل.*الفلوس جاهزة/);
  });

  it('records native readiness edits on a linked buyer and ignores unrelated changes', () => {
    const linked = { sellFirstLeadId: PERSON_ID };
    expect(saleChanged(stageEdit(linked, { ...linked, moneyReadiness: 'READY' }), [])[0].name).toContain(PERSON_ID);
    expect(saleChanged(stageEdit(linked, { ...linked, buyerStage: 'DEAL' }), [])).toEqual([]);
    expect(saleChanged(stageEdit({}, { moneyReadiness: 'READY' }), [])).toEqual([]);
  });

  it('reports a stage move once, however often Twenty delivers it', async () => {
    const { api, rows } = twenty();
    const edit = stageEdit({ buyerStage: 'QUALIFIED' }, { buyerStage: 'VIEWING' });
    await emit(api, leadStageChanged(edit));
    await emit(api, leadStageChanged(edit));
    expect([...rows.values()]).toMatchObject([
      {
        eventType: 'crm.lead.stage_changed',
        module: 'crm',
        version: 1,
        subjectObject: 'person',
        subjectId: PERSON_ID,
        personId: PERSON_ID,
        occurredAt: '2026-12-10T09:00:00.000Z',
        actorId: '20202020-0000-4000-8000-000000000001',
        payload: { v: 1, side: 'buyer', from: 'QUALIFIED', to: 'VIEWING' },
      },
    ]);
  });

  it('reports a later move of the same person as a new event', () => {
    const first = leadStageChanged(stageEdit({ buyerStage: 'QUALIFIED' }, { buyerStage: 'VIEWING' }));
    const later = leadStageChanged(stageEdit({ buyerStage: 'VIEWING' }, { buyerStage: 'DEAL', updatedAt: '2026-12-10T09:05:00.000Z' }));
    expect(later[0].id).not.toBe(first[0].id);
  });

  it('reports both sides moved in one save as two events, and an unmoved stage as none', () => {
    const both = leadStageChanged(stageEdit({ buyerStage: 'QUALIFIED' }, { buyerStage: 'VIEWING', sellerStage: 'STARTED' }));
    expect(both.map((e) => [e.payload, e.name])).toEqual([
      [{ v: 1, name: 'هالة (عينة)', side: 'buyer', from: 'QUALIFIED', to: 'VIEWING' }, 'مشتري اتنقل من مؤهل لـ معاينة: ⁨هالة (عينة)⁩'],
      [{ v: 1, name: 'هالة (عينة)', side: 'seller', from: null, to: 'STARTED' }, 'بايع اتنقل من من غير مرحلة لـ اتواصل: ⁨هالة (عينة)⁩'],
    ]);
    expect(new Set(both.map((e) => e.id)).size).toBe(2);
    expect(leadStageChanged(stageEdit({}, { name: { firstName: 'هالة', lastName: 'تانية' } }))).toEqual([]);
  });

  it('reports a price change with both prices, and a save that kept the price as none', () => {
    const changed = listingPriceChanged({ recordId: LISTING_ID, properties: { before: listing(1_500_000), after: listing(1_400_000) } });
    expect(changed).toMatchObject([
      {
        eventType: 'crm.listing.price_changed',
        listingId: LISTING_ID,
        propertyId: 'a1a00000-0000-4000-8000-000002000001',
        personId: PERSON_ID,
        actorId: null,
        payload: { from: { amount: 1_500_000, currency: 'EGP' }, to: { amount: 1_400_000, currency: 'EGP' } },
      },
    ]);
    expect(listingPriceChanged({ recordId: LISTING_ID, properties: { before: listing(1_500_000), after: listing(1_500_000) } })).toEqual([]);
    expect(listingPriceChanged({ recordId: LISTING_ID, properties: { before: listing(1_500_000), after: listing(1_500_000, 'USD') } })).toHaveLength(1);
  });

  it('dates a new record by its createdAt, so a replay keeps its id', () => {
    const created = { recordId: LISTING_ID, properties: { after: listing(1_500_000) } };
    expect(listingCreated(created)[0]).toMatchObject({ eventType: 'crm.listing.created', occurredAt: '2026-12-01T10:00:00.000Z' });
    expect(listingCreated(created)[0].id).toBe(listingCreated(created)[0].id);
    expect(personCreated({ recordId: PERSON_ID, properties: { after: person() } })[0]).toMatchObject({ eventType: 'crm.person.created', personId: PERSON_ID });
    expect(
      wishCreated({ recordId: 'w1', properties: { after: { name: 'طلب', buyerId: PERSON_ID, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' } } })[0],
    ).toMatchObject({ eventType: 'crm.wish.created', subjectObject: 'wish', subjectId: 'w1', personId: PERSON_ID });
  });
});

describe('CRM events from jobs', () => {
  const matches = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `هالة ← عرض ${i}`, wishId: 'w', buyerId: PERSON_ID, listingId: `l${i}`, sightingId: null, fit: 'EXACT' as const }));

  it('writes a burst of 450 match events 200 to a request, once each across reruns', async () => {
    const { api, rows, creates } = twenty();
    expect(await emit(api, matchesCreated(matches(450), new Date('2026-12-10T09:00:00Z')))).toBe(450);
    expect(creates).toEqual([200, 200, 50]);
    expect(await emit(api, matchesCreated(matches(451), new Date('2026-12-10T09:05:00Z')))).toBe(1);
    expect(rows.size).toBe(451);
  });

  it('reports a listing aged once per confirmation period', () => {
    const stale = { id: LISTING_ID, name: 'شقة (عينة)', lastConfirmedAt: '2026-10-01T00:00:00.000Z', ownerId: null };
    const [today] = listingsAged('unconfirmed', [stale], new Date('2026-12-10T06:00:00Z'));
    const [tomorrow] = listingsAged('unconfirmed', [stale], new Date('2026-12-11T06:00:00Z'));
    const [nextPeriod] = listingsAged('unconfirmed', [{ ...stale, lastConfirmedAt: '2026-11-01T00:00:00.000Z' }], new Date('2026-12-11T06:00:00Z'));
    expect(tomorrow.id).toBe(today.id);
    expect(nextPeriod.id).not.toBe(today.id);
    expect(today).toMatchObject({ eventType: 'crm.listing.unconfirmed', listingId: LISTING_ID, name: 'عرض محتاج تأكيد من المالك: ⁨شقة (عينة)⁩' });
  });
});
