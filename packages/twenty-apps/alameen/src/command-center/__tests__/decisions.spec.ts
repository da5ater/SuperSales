import { describe, expect, it, vi } from 'vitest';

import { type Api, type DecisionItem } from 'src/command-center/contract';
import { CRM_DECISIONS } from 'src/command-center/crm/decisions';
import { LISTING } from 'src/ids';

const NOW = new Date('2026-12-10T12:00:00Z');
// The item the queue re-read before an approve; the types below re-read their own record and ignore it.
const SEEN: DecisionItem = { recordId: 'x', version: 'v', line: '', detail: null, money: { amount: null, currency: null }, dueAt: null, open: { subject: 'listing', id: 'x' } };
const money = (amount: number | null, currencyCode = 'EGP') => ({ amountMicros: amount === null ? null : amount * 1_000_000, currencyCode });

// A fake Twenty: reads answer by plural name, updates are recorded and answer the ids they are given. Creates
// are recorded too, and a create of an id already made fails the way Twenty's does.
const fakeApi = (tables: Record<string, unknown[]>, written: string[] = []) => {
  const made = new Set<string>();
  const api = {
    readAll: vi.fn(async (plural: string, _fields?: string, _filter?: string) => tables[plural] ?? []),
    readWhereIn: vi.fn(async (plural: string, _fields?: string, field?: string) => (field === 'id' && (plural === 'calls' || plural === 'proposals') ? [...made].map((id) => ({ id })) : (tables[plural] ?? []))),
    createMany: vi.fn(async (singular: string, _plural: string, rows: { id: string }[]) => {
      if (rows.some((row) => made.has(row.id))) throw new Error('GraphQL graphql 200: A duplicate entry was detected');
      for (const { id, ...row } of rows) {
        made.add(id);
        written.push(`create ${singular} ${JSON.stringify(row)}`);
      }
      return rows.length;
    }),
    updateByValueIds: vi.fn(async (singular: string, _plural: string, changes: { id: string }[], data: (value: unknown) => object, guard = '') => {
      written.push(`${singular} ${JSON.stringify(data(changes[0]))} ${guard}`.trim());
      return tables[`written${singular}`] === undefined ? changes.map((change) => change.id) : [];
    }),
  };
  return { api: api as unknown as Api, calls: api, written };
};

describe('followUp.due', () => {
  const person = (id: string, over: object = {}) => ({
    id,
    name: { firstName: 'سمير', lastName: '(عينة)' },
    followUpAt: '2026-12-08T10:00:00.000Z',
    buyerStage: null,
    sellerStage: null,
    priceWanted: money(null),
    phones: { primaryPhoneNumber: '10999900', primaryPhoneCallingCode: '+20' },
    ...over,
  });

  it('skips people lost on either side and prices a seller by what they want, a buyer by their biggest open wish', async () => {
    const { api } = fakeApi({
      people: [person('seller', { sellerStage: 'CALL', priceWanted: money(2_000_000) }), person('buyer'), person('lost-buyer', { buyerStage: 'LOST' }), person('lost-seller', { sellerStage: 'LOST' })],
      wishes: [
        { buyerId: 'buyer', status: 'ACTIVE', budgetMax: money(1_500_000) },
        { buyerId: 'buyer', status: 'ACTIVE', budgetMax: money(900_000) },
        { buyerId: 'buyer', status: 'DROPPED', budgetMax: money(9_000_000) },
        { buyerId: 'buyer', status: 'ACTIVE', budgetMax: money(8_000_000, 'USD') },
      ],
    });
    const items = await CRM_DECISIONS['followUp.due'].read(api, NOW);

    expect(items.map((i) => i.recordId)).toEqual(['seller', 'buyer']);
    expect(items[0].money).toEqual({ amount: 2_000_000, currency: 'EGP' });
    expect(items[1].money).toEqual({ amount: 1_500_000, currency: 'EGP' });
    expect(items[0]).toMatchObject({ version: '2026-12-08T10:00:00.000Z', dueAt: '2026-12-08T10:00:00.000Z', open: { subject: 'person', id: 'seller' }, line: 'متابعة: ⁨سمير (عينة)⁩' });
    expect(items[0].detail).toBe('بايع: اتكلمنا · ⁨+2010999900⁩');
  });

  it('skips a SPAM person whatever the stages say', async () => {
    const { api } = fakeApi({ people: [person('spam', { buyerStage: 'QUALIFIED', lostReason: 'SPAM' }), person('kept', { lostReason: 'WENT_SILENT' })] });
    expect((await CRM_DECISIONS['followUp.due'].read(api, NOW)).map((i) => i.recordId)).toEqual(['kept']);
  });

  it('logs the follow-up as a Call, then clears the date only while it is still the one that was read', async () => {
    const { api, written } = fakeApi({ people: [person('p')] });

    expect(await CRM_DECISIONS['followUp.due'].approve!.run(api, 'p', NOW)).toBe(true);
    expect(written).toEqual([
      'create Call {"name":"متابعة من اليوم","personId":"p","calledAt":"2026-12-10T12:00:00.000Z","channel":"PHONE","outcome":null}',
      'Person {"followUpAt":null} followUpAt: { eq: "2026-12-08T10:00:00.000Z" }',
    ]);

    const moved = fakeApi({ people: [person('p')], writtenPerson: [] });
    expect(await CRM_DECISIONS['followUp.due'].approve!.run(moved.api, 'p', NOW)).toBe(false);

    const gone = fakeApi({ people: [] });
    expect(await CRM_DECISIONS['followUp.due'].approve!.run(gone.api, 'p', NOW)).toBe(false);
    expect(gone.written).toEqual([]);
  });

  it('logs one Call for a double click, even when both clicks read the date before either cleared it', async () => {
    const { api, written } = fakeApi({ people: [person('p')] });
    await Promise.all([CRM_DECISIONS['followUp.due'].approve!.run(api, 'p', NOW), CRM_DECISIONS['followUp.due'].approve!.run(api, 'p', NOW)]);
    expect(written.filter((w) => w.startsWith('create Call'))).toHaveLength(1);
  });
});

describe('call decisions', () => {
  const task = { id: 't1', title: 'اتصل بالمالك وأكد العرض: شقة', dueAt: '2026-12-10T06:00:00.000Z', taskTargets: { edges: [{ node: { targetListingId: 'l1' } }, { node: { targetListingId: null } }] } };
  const listing = { id: 'l1', status: 'UNCONFIRMED', name: 'شقة (عينة)', askingPrice: money(1_200_000), owner: { name: { firstName: 'مالك', lastName: '(عينة)' }, phones: null } };

  it('reads each kind of call as its own type, priced by the listing, opening the listing', async () => {
    const { api, calls } = fakeApi({ tasks: [task], listings: [listing] });
    const [call] = await CRM_DECISIONS['call.due'].read(api, NOW);

    expect(call).toMatchObject({ recordId: 't1', version: task.dueAt, money: { amount: 1_200_000, currency: 'EGP' }, open: { subject: 'listing', id: 'l1' }, detail: '⁨مالك (عينة)⁩' });
    expect(call.line).toBe('اتصل بالمالك وأكد العرض: ⁨شقة (عينة)⁩');
    expect(calls.readAll.mock.calls[0][2]).toContain('taskKind: { eq: OWNER_CALL }');
    await CRM_DECISIONS['call.escalation'].read(api, NOW);
    expect(calls.readAll.mock.calls[1][2]).toContain('taskKind: { eq: OWNER_ESCALATION }');
  });

  const DUE = 'dueAt: { eq: "2026-12-10T06:00:00.000Z" }';

  it('confirms the listing first, in one write, then closes the task', async () => {
    const { api, written } = fakeApi({ tasks: [task], listings: [listing] });

    expect(await CRM_DECISIONS['call.due'].approve!.run(api, 't1', NOW)).toBe(true);
    expect(written).toEqual([
      'Listing {"status":"AVAILABLE","lastConfirmedAt":"2026-12-10T12:00:00.000Z"} status: { eq: UNCONFIRMED }',
      `Task {"status":"DONE"} status: { in: [TODO, IN_PROGRESS] }, ${DUE}`,
    ]);
  });

  it('only dates a listing that is still available or reserved, and leaves a withdrawn one alone', async () => {
    for (const status of ['AVAILABLE', 'RESERVED']) {
      const { api, written } = fakeApi({ tasks: [task], listings: [{ ...listing, status }] });
      expect(await CRM_DECISIONS['call.due'].approve!.run(api, 't1', NOW)).toBe(true);
      expect(written[0]).toBe(`Listing {"lastConfirmedAt":"2026-12-10T12:00:00.000Z"} status: { eq: ${status} }`);
      expect(written).toHaveLength(2);
    }
    const withdrawn = fakeApi({ tasks: [task], listings: [{ ...listing, status: 'WITHDRAWN' }] });
    expect(await CRM_DECISIONS['call.due'].approve!.run(withdrawn.api, 't1', NOW)).toBe(true);
    expect(withdrawn.written).toEqual([`Task {"status":"DONE"} status: { in: [TODO, IN_PROGRESS] }, ${DUE}`]);
  });

  it('leaves the task open and retryable when the listing write fails or finds the listing changed', async () => {
    const failing = fakeApi({ tasks: [task], listings: [listing] });
    failing.calls.updateByValueIds.mockRejectedValueOnce(new Error('boom'));
    await expect(CRM_DECISIONS['call.due'].approve!.run(failing.api, 't1', NOW)).rejects.toThrow('boom');
    expect(failing.written).toEqual([]);

    const moved = fakeApi({ tasks: [task], listings: [listing], writtenListing: [] });
    expect(await CRM_DECISIONS['call.due'].approve!.run(moved.api, 't1', NOW)).toBe(false);
    expect(moved.written).toHaveLength(1);

    const settled = fakeApi({ tasks: [task], listings: [{ ...listing, status: 'WITHDRAWN' }], writtenTask: [] });
    expect(await CRM_DECISIONS['call.due'].approve!.run(settled.api, 't1', NOW)).toBe(false);
  });

  it('closes a call with no listing and confirms nothing', async () => {
    const { api, written } = fakeApi({ tasks: [{ ...task, taskTargets: { edges: [] } }] });
    const [call] = await CRM_DECISIONS['call.due'].read(api, NOW);

    expect(call.open).toEqual({ subject: 'task', id: 't1' });
    expect(call.money).toEqual({ amount: null, currency: null });
    expect(await CRM_DECISIONS['call.due'].approve!.run(api, 't1', NOW)).toBe(true);
    expect(written).toHaveLength(1);
  });
});

describe('match.new', () => {
  const match = (over: object) => ({ id: 'm', fit: 'OVER_BUDGET', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', buyer: { name: { firstName: 'سمير', lastName: '' } }, listing: null, sighting: null, ...over });

  it('prices a match by its listing, or a sighting\'s whole price, and ages it from its creation', async () => {
    const { api } = fakeApi({
      matches: [
        match({ id: 'a', listing: { id: 'l', name: 'شقة', askingPrice: money(3_000_000) } }),
        match({ id: 'b', sighting: { id: 's', name: 'بوست', price: money(20_000), priceUnit: 'PER_M2', property: { sizeM2: 100 } } }),
        match({ id: 'c', sighting: { id: 's', name: 'بوست', price: money(20_000, 'USD'), priceUnit: 'TOTAL', property: null } }),
      ],
    });
    const items = await CRM_DECISIONS['match.new'].read(api, NOW);

    expect(items.map((i) => i.money)).toEqual([
      { amount: 3_000_000, currency: 'EGP' },
      { amount: 2_000_000, currency: 'EGP' },
      { amount: null, currency: 'USD' },
    ]);
    expect(items[0]).toMatchObject({ dueAt: '2026-12-01T00:00:00.000Z', version: '2026-12-02T00:00:00.000Z', detail: 'فوق الميزانية', open: { subject: 'match', id: 'a' }, line: 'مطابقة جديدة: ⁨سمير⁩ ← ⁨شقة⁩' });
  });

  it('leaves out a match whose buyer, or whose listing or sighting, is trashed', async () => {
    const listing = { id: 'l', name: 'شقة', askingPrice: money(3_000_000) };
    const { api } = fakeApi({
      matches: [
        match({ id: 'kept', listing }),
        match({ id: 'no-buyer', buyer: null, listing }),
        match({ id: 'no-offer' }),
      ],
    });

    expect((await CRM_DECISIONS['match.new'].read(api, NOW)).map((i) => i.recordId)).toEqual(['kept']);
  });

  it('gives a role that cannot read sightings its listing matches, and fails on any other error', async () => {
    const listing = { id: 'l', name: 'شقة', askingPrice: money(3_000_000) };
    const rows = [match({ id: 'on-listing', listing }), match({ id: 'on-sighting' })];
    const refusing = (message: string) =>
      ({ readAll: vi.fn(async (_plural: string, fields: string) => (fields.includes('sighting') ? Promise.reject(new Error(message)) : rows)) }) as unknown as Api;

    expect((await CRM_DECISIONS['match.new'].read(refusing('GraphQL: PERMISSION_DENIED'), NOW)).map((i) => i.recordId)).toEqual(['on-listing']);
    await expect(CRM_DECISIONS['match.new'].read(refusing('network down'), NOW)).rejects.toThrow('network down');
  });

  it('offers a match only while it is new, logging a sighting match in no offered log', async () => {
    const { api, written } = fakeApi({ matches: [{ id: 'm', name: 'سمير ← بوست', buyerId: 'b', listingId: null }] });
    expect(await CRM_DECISIONS['match.new'].approve!.run(api, 'm', NOW)).toBe(true);
    expect(written).toEqual(['Match {"status":"OFFERED"} status: { eq: NEW }']);
    expect(await CRM_DECISIONS['match.new'].approve!.run(fakeApi({ writtenMatch: [] }).api, 'm', NOW)).toBe(false);
  });

  it('logs the listing it offers to the buyer as a Proposal, once however often it is clicked', async () => {
    const { api, written } = fakeApi({ matches: [{ id: 'm', name: 'سمير ← شقة', buyerId: 'b', listingId: 'l' }] });
    expect(await CRM_DECISIONS['match.new'].approve!.run(api, 'm', NOW)).toBe(true);
    expect(await CRM_DECISIONS['match.new'].approve!.run(api, 'm', NOW)).toBe(true);
    expect(written).toEqual([
      'Match {"status":"OFFERED"} status: { eq: NEW }',
      `create Proposal ${JSON.stringify({ name: 'سمير ← شقة', buyerId: 'b', listingId: 'l', proposedAt: NOW.toISOString(), outcome: 'WAITING' })}`,
      'Match {"status":"OFFERED"} status: { eq: NEW }',
    ]);
  });
});

describe('broker.suspected', () => {
  const person = (over: object = {}) => ({ id: 'b1', name: { firstName: 'سمسار', lastName: '(عينة)' }, propertiesSeen: 3, groupsSeen: 2, ...over });

  it('reads people rated HIGH with no decision, in the type\'s own words, with no money or due date', async () => {
    const { api, calls } = fakeApi({ people: [person(), person({ id: 'b2', propertiesSeen: null, groupsSeen: null })] });
    const [first, second] = await CRM_DECISIONS['broker.suspected'].read(api, NOW);

    expect(calls.readAll.mock.calls[0][2]).toContain('brokerLikelihood: { eq: HIGH }, brokerStatus: { is: NULL }');
    expect(first).toEqual({
      recordId: 'b1',
      version: '3.2',
      line: 'شكله سمسار: ⁨سمسار (عينة)⁩',
      detail: '3 شقق في 2 جروب',
      money: { amount: null, currency: null },
      dueAt: null,
      open: { subject: 'person', id: 'b1' },
    });
    expect(second.version).toBe('0.0');
    expect(CRM_DECISIONS['broker.suspected']).toMatchObject({ urgency: 1, label: 'شكله سمسار' });
  });

  it('marks the person a broker only while nobody has decided', async () => {
    const { api, written } = fakeApi({});
    expect(await CRM_DECISIONS['broker.suspected'].approve!.run(api, 'b1', NOW)).toBe(true);
    expect(written).toEqual(['Person {"brokerStatus":"BROKER"} brokerStatus: { is: NULL }']);
    expect(await CRM_DECISIONS['broker.suspected'].approve!.run(fakeApi({ writtenPerson: [] }).api, 'b1', NOW)).toBe(false);
  });
});

describe('lead reminders', () => {
  const task = (over: object = {}) => ({
    id: 't1',
    title: 'عميل ساكت · مفيش تواصل: اسم قديم',
    createdAt: '2026-12-10T06:15:00.000Z',
    dueAt: '2026-12-10T06:15:00.000Z',
    taskTargets: { edges: [{ node: { targetPersonId: null } }, { node: { targetPersonId: 'p1' } }] },
    ...over,
  });
  const lead = { id: 'p1', name: { firstName: 'Sam', lastName: '(عينة)' }, phones: { primaryPhoneNumber: '1099990061', primaryPhoneCallingCode: '+20' }, buyerStage: 'STARTED', sellerStage: null };
  const CREATED = 'createdAt: { eq: "2026-12-10T06:15:00.000Z" }';

  it('reads each step as its own type, in the task\'s step and reason with the person\'s current name isolated', async () => {
    const { api, calls } = fakeApi({ tasks: [task()], people: [lead] });
    const [item] = await CRM_DECISIONS['lead.nudge'].read(api, NOW);

    expect(item).toEqual({
      recordId: 't1',
      version: '2026-12-10T06:15:00.000Z',
      line: 'عميل ساكت · مفيش تواصل: ⁨Sam (عينة)⁩',
      detail: 'مشتري: اتواصل · ⁨+201099990061⁩',
      money: { amount: null, currency: null },
      dueAt: '2026-12-10T06:15:00.000Z',
      open: { subject: 'person', id: 'p1' },
    });
    expect(calls.readAll.mock.calls[0][2]).toContain('taskKind: { eq: LEAD_NUDGE }, status: { in: [TODO, IN_PROGRESS] }');
    await CRM_DECISIONS['lead.escalation'].read(api, NOW);
    await CRM_DECISIONS['lead.close'].read(api, NOW);
    expect(calls.readAll.mock.calls.map((c) => /taskKind: \{ eq: (\w+)/.exec(c[2]!)?.[1])).toEqual(['LEAD_NUDGE', 'LEAD_ESCALATION', 'LEAD_CLOSE']);
    expect(CRM_DECISIONS['lead.close'].approve).toBeNull();
  });

  it('opens the task when its person is gone', async () => {
    const { api } = fakeApi({ tasks: [task({ title: null, taskTargets: { edges: [] } })] });
    const [item] = await CRM_DECISIONS['lead.escalation'].read(api, NOW);
    expect(item).toMatchObject({ line: 'لسه ساكت', open: { subject: 'task', id: 't1' }, detail: null });
  });

  it('كلمته logs the contact as a Call, then closes the task while it is open and the step it was read as', async () => {
    const { api, written } = fakeApi({ tasks: [task()], people: [lead] });
    expect(await CRM_DECISIONS['lead.nudge'].approve!.run(api, 't1', NOW)).toBe(true);
    expect(written).toEqual([
      'create Call {"name":"متابعة من اليوم","personId":"p1","calledAt":"2026-12-10T12:00:00.000Z","channel":"PHONE","outcome":null}',
      `Task {"status":"DONE"} status: { in: [TODO, IN_PROGRESS] }, ${CREATED}`,
    ]);
  });

  it('makes one Call for a double click and answers false once the task is settled', async () => {
    const { api, written } = fakeApi({ tasks: [task()], people: [lead] });
    await Promise.all([CRM_DECISIONS['lead.nudge'].approve!.run(api, 't1', NOW), CRM_DECISIONS['lead.nudge'].approve!.run(api, 't1', NOW)]);
    expect(written.filter((w) => w.startsWith('create Call'))).toHaveLength(1);

    const settled = fakeApi({ tasks: [task()], people: [lead], writtenTask: [] });
    expect(await CRM_DECISIONS['lead.nudge'].approve!.run(settled.api, 't1', NOW)).toBe(false);
    const gone = fakeApi({ tasks: [], people: [lead] });
    expect(await CRM_DECISIONS['lead.nudge'].approve!.run(gone.api, 't1', NOW)).toBe(false);
    expect(gone.written).toEqual([]);
  });
});

describe('booking.today', () => {
  const booked = (id: string, over: object = {}) => ({
    id,
    name: { firstName: 'محجوز', lastName: '(عينة)' },
    phones: null,
    buyerStage: 'CALL_BOOKED',
    sellerStage: null,
    lostReason: null,
    bookedAt: '2026-12-10T15:00:00.000Z',
    ...over,
  });

  it('reads today\'s booked times by the person, skipping lost and SPAM people, with nothing to approve', async () => {
    const { api, calls } = fakeApi({
      people: [booked('buyer'), booked('seller', { buyerStage: null, sellerStage: 'SHOOT_BOOKED' }), booked('lost', { buyerStage: 'LOST' }), booked('spam', { lostReason: 'SPAM' })],
    });
    const items = await CRM_DECISIONS['booking.today'].read(api, NOW);

    expect(items.map((i) => i.recordId)).toEqual(['buyer', 'seller']);
    expect(items[0]).toMatchObject({ line: 'مكالمة النهارده: ⁨محجوز (عينة)⁩', version: '2026-12-10T15:00:00.000Z', dueAt: '2026-12-10T15:00:00.000Z', open: { subject: 'person', id: 'buyer' } });
    expect(items[1].line).toBe('تصوير النهارده: ⁨محجوز (عينة)⁩');
    expect(calls.readAll.mock.calls[0][2]).toMatch(/and: \[\{ bookedAt: \{ gte: "[^"]+" \} \}, \{ bookedAt: \{ lt: "[^"]+" \} \}\]/);
    expect(CRM_DECISIONS['booking.today'].approve).toBeNull();
  });
});

describe('viewing.noFee', () => {
  const viewing = (id: string, over: object = {}) => ({
    id,
    name: 'معاينة شقة (عينة)',
    startsAt: '2026-12-11T15:00:00.000Z',
    buyer: { name: { firstName: 'هالة', lastName: '(عينة)' } },
    listing: { name: 'شقة وسط البلد', askingPrice: money(1_200_000) },
    ...over,
  });

  it('flags booked and confirmed viewings with no fee % by the viewing, with nothing to approve', async () => {
    const { api, calls } = fakeApi({ viewings: [viewing('v1'), viewing('v2', { name: null, buyer: null, listing: null, startsAt: null })] });
    const items = await CRM_DECISIONS['viewing.noFee'].read(api, NOW);

    expect(items[0]).toMatchObject({
      recordId: 'v1',
      line: 'معاينة محجوزة من غير عمولة متفق عليها: ⁨معاينة شقة (عينة)⁩',
      detail: '⁨هالة (عينة)⁩ · ⁨شقة وسط البلد⁩',
      money: { amount: 1_200_000, currency: 'EGP' },
      version: '2026-12-11T15:00:00.000Z',
      dueAt: '2026-12-11T15:00:00.000Z',
      open: { subject: 'viewing', id: 'v1' },
    });
    expect(items[1]).toMatchObject({ line: 'معاينة محجوزة من غير عمولة متفق عليها', detail: null, money: { amount: null }, version: 'v2', dueAt: null });
    expect(calls.readAll.mock.calls[0][2]).toBe('{ status: { in: [BOOKED, CONFIRMED] }, feePercent: { is: NULL } }');
    expect(CRM_DECISIONS['viewing.noFee'].approve).toBeNull();
  });
});

describe('viewing.toBook', () => {
  const buyer = (id: string, buyerStage: string, over: object = {}) => ({
    id,
    name: { firstName: 'هاني', lastName: '(عينة)' },
    phones: { primaryPhoneNumber: '10999900', primaryPhoneCallingCode: '+20' },
    buyerStage,
    lostReason: null,
    ...over,
  });
  const viewing = (id: string, buyerId: string, status: string, startsAt: string) => ({ id, buyerId, status, startsAt, createdAt: '2026-12-01T00:00:00.000Z' });

  it('lists fee-agreed buyers with nothing booked and viewing-stage buyers whose last viewing fell through', async () => {
    const { api, calls } = fakeApi({
      people: [
        buyer('fee-none', 'FEE_AGREED'),
        buyer('fee-booked', 'FEE_AGREED'),
        buyer('fee-past-cancel', 'FEE_AGREED'),
        buyer('viewing-done', 'VIEWING'),
        buyer('viewing-cancelled', 'VIEWING'),
        buyer('viewing-no-show-then-done', 'VIEWING'),
        buyer('viewing-none', 'VIEWING'),
        buyer('spam', 'FEE_AGREED', { lostReason: 'SPAM' }),
      ],
      viewings: [
        viewing('v1', 'fee-booked', 'CONFIRMED', '2026-12-12T10:00:00.000Z'),
        viewing('v2', 'fee-past-cancel', 'CANCELLED', '2026-12-05T10:00:00.000Z'),
        viewing('v3', 'viewing-done', 'DONE', '2026-12-09T10:00:00.000Z'),
        viewing('v4', 'viewing-cancelled', 'DONE', '2026-12-01T10:00:00.000Z'),
        viewing('v5', 'viewing-cancelled', 'CANCELLED', '2026-12-08T10:00:00.000Z'),
        viewing('v6', 'viewing-no-show-then-done', 'NO_SHOW', '2026-12-02T10:00:00.000Z'),
        viewing('v7', 'viewing-no-show-then-done', 'DONE', '2026-12-06T10:00:00.000Z'),
      ],
    });
    const items = await CRM_DECISIONS['viewing.toBook'].read(api, NOW);

    expect(items.map((i) => i.recordId)).toEqual(['fee-none', 'fee-past-cancel', 'viewing-cancelled', 'viewing-none']);
    expect(calls.readAll.mock.calls[0][2]).toBe('{ buyerStage: { in: [FEE_AGREED, VIEWING] } }');
    expect(items[0]).toMatchObject({ line: 'محتاج معاينة تتحجز: ⁨هاني (عينة)⁩', detail: 'مشتري: وافق على العمولة · ⁨+2010999900⁩', version: 'FEE_AGREED|none', open: { subject: 'person', id: 'fee-none' } });
    expect(items[1]).toMatchObject({ line: 'المعاينة اتلغت، احجزله تاني: ⁨هاني (عينة)⁩', version: 'FEE_AGREED|v2:CANCELLED' });
    expect(items[2]).toMatchObject({ line: 'المعاينة اتلغت، احجزله تاني: ⁨هاني (عينة)⁩', version: 'VIEWING|v5:CANCELLED' });
    expect(CRM_DECISIONS['viewing.toBook'].approve).toBeNull();
  });

  it('reads no viewings when no buyer is waiting on one', async () => {
    const { api, calls } = fakeApi({ people: [] });
    expect(await CRM_DECISIONS['viewing.toBook'].read(api, NOW)).toEqual([]);
    expect(calls.readWhereIn).not.toHaveBeenCalled();
  });
});

describe('visit.approve', () => {
  const VISITED = '2026-12-09T08:00:00.000Z';
  const PHOTO = [{ fileId: 'photo-1' }];
  const KEY = `${VISITED}|photo-1`;
  const listing = (id: string, over: object = {}) => ({
    id,
    name: 'شقة شارع الجيش (عينة)',
    status: 'AVAILABLE',
    askingPrice: money(2_500_000),
    visitedAt: VISITED,
    visitPhoto: PHOTO,
    visitApprovedAt: null,
    visitApprovedFor: null,
    ...over,
  });
  const spec = CRM_DECISIONS['visit.approve'];

  it('asks about a visit never approved, or another time or photo than the approved one; only Mohamed may approve', async () => {
    const { api, calls } = fakeApi({
      listings: [
        listing('new'),
        listing('backdated', { visitedAt: '2026-12-01T08:00:00.000Z', visitApprovedAt: '2026-12-09T09:00:00.000Z', visitApprovedFor: KEY }),
        listing('swapped', { visitPhoto: [{ fileId: 'photo-2' }], visitApprovedAt: '2026-12-09T09:00:00.000Z', visitApprovedFor: KEY }),
        listing('approved', { visitApprovedAt: '2026-12-09T09:00:00.000Z', visitApprovedFor: KEY }),
        listing('no photo', { visitPhoto: [] }),
      ],
    });
    const items = await spec.read(api, NOW);

    expect(items.map((i) => i.recordId)).toEqual(['new', 'backdated', 'swapped']);
    expect(items[0]).toMatchObject({
      line: 'صورة زيارة مستنية موافقتك: ⁨شقة شارع الجيش (عينة)⁩',
      detail: 'زرناه 9 ديسمبر',
      version: KEY,
      money: { amount: 2_500_000, currency: 'EGP' },
      dueAt: null,
      open: { subject: 'listing', id: 'new' },
    });
    expect(items[2].version).toBe(`${VISITED}|photo-2`);
    expect(calls.readAll.mock.calls[0][2]).toBe('{ visitedAt: { is: NOT_NULL }, status: { in: [AVAILABLE, RESERVED, UNCONFIRMED] } }');
    expect(spec.approve).toMatchObject({ label: 'الصورة تمام' });
    // A role that can't read what the row is read from, or what the approve writes, never sees the type.
    const read = spec.access.fields.map((f) => f.field);
    expect(read).toEqual(expect.arrayContaining([...spec.approve!.fields!.map((f) => f.field), LISTING.field.visitedAt, LISTING.field.visitPhoto]));
    expect(spec.approve?.fields).toHaveLength(2);
  });

  // Each read of the listing answers the next of `reads` (a function throws); writes are recorded with any guard.
  const sequence = (reads: (object[] | (() => never))[]) => {
    const written: string[] = [];
    let read = 0;
    const api = {
      readAll: vi.fn(async () => {
        const next = reads[Math.min(read++, reads.length - 1)];
        return typeof next === 'function' ? next() : next;
      }),
      updateByValueIds: vi.fn(async (_singular: string, _plural: string, changes: { id: string }[], data: (value: unknown) => object, guard?: string) => {
        written.push(`${JSON.stringify(data(true))}${guard ? ` ${guard}` : ''}`);
        return changes.map((change) => change.id);
      }),
    };
    return { api: api as unknown as Api, written };
  };
  const seen = (version: string): DecisionItem => ({ ...SEEN, recordId: 'l1', version });
  const APPROVE = `{"visitApprovedFor":"${KEY}","visitApprovedAt":"${NOW.toISOString()}"}`;

  it('writes the approval of the exact visit he saw', async () => {
    const { api, written } = sequence([[listing('l1')]]);
    expect(await spec.approve!.run(api, 'l1', NOW, seen(KEY))).toBe(true);
    expect(written).toEqual([APPROVE]);
  });

  it('refuses a visit that changed since the row, or one already approved, and writes nothing', async () => {
    const changed = sequence([[listing('l1', { visitPhoto: [{ fileId: 'photo-2' }] })]]);
    expect(await spec.approve!.run(changed.api, 'l1', NOW, seen(KEY))).toBe(false);
    const approved = sequence([[listing('l1', { visitApprovedFor: KEY })]]);
    expect(await spec.approve!.run(approved.api, 'l1', NOW, seen(KEY))).toBe(false);
    const unseen = sequence([[listing('l1')]]);
    expect(await spec.approve!.run(unseen.api, 'l1', NOW)).toBe(false);
    expect([...changed.written, ...approved.written, ...unseen.written]).toEqual([]);
  });

  it('replaces an older approval with the one he just gave', async () => {
    const OLD = { visitApprovedFor: '2026-12-01T08:00:00.000Z|photo-0', visitApprovedAt: '2026-12-01T08:00:00.000Z' };
    const { api, written } = sequence([[listing('l1', OLD)]]);
    expect(await spec.approve!.run(api, 'l1', NOW, seen(KEY))).toBe(true);
    expect(written).toEqual([APPROVE]);
  });
});
