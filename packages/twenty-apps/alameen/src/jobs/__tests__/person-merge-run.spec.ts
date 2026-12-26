import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { leadStageChanged } from 'src/command-center/crm/events';
import callerLookup, { type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';
import { uid } from 'src/ids';
import { createApi, MAX_ROWS } from 'src/jobs/api';
import { discoverPersonRefs, failWhenNothingMerged, type MetaField, type MetaObject, noteMarkdown, personFields, runPersonMerge } from 'src/jobs/person-merge-run';
import { type Run } from 'src/running/track';

vi.mock('src/roles/viewer', () => ({ readViewerAccess: async () => ({ canRead: () => true, canUpdate: () => true, canSoftDelete: () => true }) }));

const NOW = new Date('2026-12-13T12:00:00.000Z');

// --- the metadata fixture: Person with plain, self and morph relations pointing at it ---------------------------
const field = (name: string, type: string, over: Partial<MetaField> = {}): MetaField => ({
  name,
  label: `ل${name}`,
  type,
  isActive: true,
  isSystem: false,
  settings: null,
  relation: null,
  ...over,
});
const oneToMany = (name: string, singular: string, plural: string, target: string, over: Partial<MetaField> = {}) =>
  field(name, 'RELATION', {
    settings: { relationType: 'ONE_TO_MANY' },
    relation: { type: 'ONE_TO_MANY', targetObjectMetadata: { nameSingular: singular, namePlural: plural }, targetFieldMetadata: { name: target } },
    ...over,
  });
const manyToOne = (name: string, singular: string, plural: string, inverse: string) =>
  field(name, 'RELATION', {
    settings: { relationType: 'MANY_TO_ONE', joinColumnName: `${name}Id` },
    relation: { type: 'MANY_TO_ONE', targetObjectMetadata: { nameSingular: singular, namePlural: plural }, targetFieldMetadata: { name: inverse } },
  });
// A morph group as fieldsList returns it: one field, its own joinColumnName an arbitrary member's, and one
// morphRelations entry per target with that member's join column.
const morph = (name: string, targets: readonly string[]) =>
  field(name, 'MORPH_RELATION', {
    settings: { relationType: 'MANY_TO_ONE', joinColumnName: `${name}${targets[0][0].toUpperCase()}${targets[0].slice(1)}Id` },
    morphRelations: targets.map((target) => ({
      type: 'MANY_TO_ONE',
      targetObjectMetadata: { nameSingular: target },
      sourceFieldMetadata: { name, settings: { joinColumnName: `${name}${target[0].toUpperCase()}${target.slice(1)}Id` } },
    })),
  });

const baseObjects = (): MetaObject[] => [
  {
    nameSingular: 'person',
    namePlural: 'people',
    isActive: true,
    fieldsList: [
      field('id', 'UUID', { isSystem: true }),
      field('createdAt', 'DATE_TIME'),
      field('updatedAt', 'DATE_TIME'),
      field('position', 'POSITION', { isSystem: true }),
      field('name', 'FULL_NAME'),
      field('phones', 'PHONES'),
      field('emails', 'EMAILS'),
      field('city', 'TEXT'),
      field('jobTitle', 'TEXT'),
      field('buyerStage', 'SELECT'),
      field('brokerLikelihood', 'SELECT'),
      field('avatarFile', 'FILES'),
      field('inLeadsGroup', 'BOOLEAN'),
      field('brokerStatus', 'SELECT'),
      manyToOne('company', 'company', 'companies', 'people'),
      manyToOne('referredBy', 'person', 'people', 'referrals'),
      oneToMany('referrals', 'person', 'people', 'referredBy'),
      manyToOne('sellFirstLead', 'person', 'people', 'buyersWaitingOnSale'),
      oneToMany('buyersWaitingOnSale', 'person', 'people', 'sellFirstLead'),
      manyToOne('mergedInto', 'person', 'people', 'mergedFrom'),
      oneToMany('mergedFrom', 'person', 'people', 'mergedInto'),
      oneToMany('calls', 'call', 'calls', 'person'),
      oneToMany('opsEvents', 'opsEvent', 'opsEvents', 'person'),
      oneToMany('noteTargets', 'noteTarget', 'noteTargets', 'target'),
      oneToMany('timelineActivities', 'timelineActivity', 'timelineActivities', 'target'),
      oneToMany('pointOfContactForOpportunities', 'opportunity', 'opportunities', 'pointOfContact', { isActive: false }),
    ],
  },
  { nameSingular: 'call', namePlural: 'calls', labelPlural: 'مكالمات', isActive: true, fieldsList: [manyToOne('person', 'person', 'people', 'calls')] },
  { nameSingular: 'opsEvent', namePlural: 'opsEvents', isActive: true, fieldsList: [manyToOne('person', 'person', 'people', 'opsEvents')] },
  {
    nameSingular: 'noteTarget',
    namePlural: 'noteTargets',
    labelPlural: 'ملاحظات',
    isActive: true,
    fieldsList: [manyToOne('note', 'note', 'notes', 'noteTargets'), morph('target', ['company', 'person', 'listing'])],
  },
  { nameSingular: 'timelineActivity', namePlural: 'timelineActivities', isActive: true, fieldsList: [morph('target', ['variable', 'person'])] },
  { nameSingular: 'opportunity', namePlural: 'opportunities', isActive: false, fieldsList: [manyToOne('pointOfContact', 'person', 'people', 'x')] },
  { nameSingular: 'company', namePlural: 'companies', isActive: true, fieldsList: [] },
  { nameSingular: 'note', namePlural: 'notes', isActive: true, fieldsList: [] },
];

it('never copies the sale resolution marker or includes it in the merge note', () => {
  const objects = baseObjects();
  const original = personFields(objects);
  objects[0].fieldsList.push(field('saleResolutionId', 'UUID'));
  expect(personFields(objects)).toEqual(original);
});

describe('discoverPersonRefs', () => {
  it('finds plain, self and morph relations to Person and leaves inactive ones out', () => {
    expect(discoverPersonRefs(baseObjects()).map((r) => `${r.plural}.${r.field}:${r.joinColumn}`)).toEqual([
      'calls.person:personId',
      'noteTargets.targetPerson:targetPersonId',
      'opsEvents.person:personId',
      'people.mergedInto:mergedIntoId',
      'people.referredBy:referredById',
      'people.sellFirstLead:sellFirstLeadId',
      'timelineActivities.targetPerson:targetPersonId',
    ]);
  });

  it('picks up a relation field nobody wrote code for', () => {
    const objects = baseObjects();
    objects[0].fieldsList.push(oneToMany('gadgets', 'gadget', 'gadgets', 'holder'));
    objects.push({ nameSingular: 'gadget', namePlural: 'gadgets', isActive: true, fieldsList: [manyToOne('holder', 'person', 'people', 'gadgets')] });
    expect(discoverPersonRefs(objects).map((r) => r.joinColumn)).toContain('holderId');
  });

  it('throws on a relation whose other side it cannot find, never skipping it', () => {
    const missing = baseObjects();
    missing.find((o) => o.nameSingular === 'timelineActivity')!.fieldsList = [];
    expect(() => discoverPersonRefs(missing)).toThrow(/timelineActivity has no field target/);
    const noMember = baseObjects();
    noMember.find((o) => o.nameSingular === 'timelineActivity')!.fieldsList = [morph('target', ['variable'])];
    expect(() => discoverPersonRefs(noMember)).toThrow(/timelineActivity.target lists no Person member/);
  });
});

// --- a fake Twenty behind fetch ---------------------------------------------------------------------------------
type Row = Record<string, unknown> & { id: string; deletedAt?: string | null };
let objects: MetaObject[];
let tables: Record<string, Map<string, Row>>;
let clock: number;
let requests: { query: string; variables: Record<string, unknown> }[];
// Runs before a request is answered; may throw to fail it after it was applied (`after: true`) or before.
let hooks: {
  match: (query: string, variables: Record<string, unknown>) => boolean;
  before?: () => void;
  failAfter?: boolean;
  failBefore?: boolean;
  emptyAnswer?: boolean;
  once?: boolean;
  done?: boolean;
}[];

const tick = () => new Date((clock += 1000)).toISOString();

// The GraphQL filter literal as JSON: keys quoted, NULL / NOT_NULL as strings, $ids from the variables.
const parseFilter = (literal: string, variables: Record<string, unknown>): unknown => {
  const parts = literal.split(/("(?:[^"\\]|\\.)*")/);
  const json = parts
    .map((part, i) =>
      i % 2 ? part : part.replace(/\$(\w+)/g, (_, name) => JSON.stringify(variables[name])).replace(/(\w+)\s*:/g, '"$1":').replace(/\b(NOT_NULL|NULL)\b/g, '"$1"'),
    )
    .join('')
    // GraphQL needs no commas between fields; JSON does.
    .replace(/([}\]"])\s+("\w+"\s*:)/g, '$1, $2');
  return JSON.parse(json);
};
const OPS = new Set(['eq', 'neq', 'in', 'is', 'gte', 'lt', 'like']);
const likeRe = (pattern: string) => new RegExp(`^${pattern.split('%').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's');
const test = (value: unknown, cond: Record<string, unknown>): boolean => {
  if (Object.keys(cond).some((k) => !OPS.has(k))) {
    return Object.entries(cond).every(([k, c]) => test((value as Record<string, unknown> | null)?.[k] ?? null, c as Record<string, unknown>));
  }
  return Object.entries(cond).every(([op, arg]) => {
    if (op === 'eq') return value === arg;
    if (op === 'neq') return value !== arg;
    if (op === 'in') return (arg as unknown[]).includes(value);
    if (op === 'is') return arg === 'NULL' ? value == null : value != null;
    if (op === 'gte') return value != null && String(value) >= String(arg);
    if (op === 'lt') return value != null && String(value) < String(arg);
    return likeRe(String(arg)).test(typeof value === 'string' ? value : JSON.stringify(value ?? null));
  });
};
const matches = (row: Row, filter: Record<string, unknown>): boolean =>
  Object.entries(filter).every(([key, cond]) => {
    if (key === 'and') return (cond as Record<string, unknown>[]).every((f) => matches(row, f));
    if (key === 'or') return (cond as Record<string, unknown>[]).some((f) => matches(row, f));
    if (key === 'not') return !matches(row, cond as Record<string, unknown>);
    return test(row[key] ?? null, cond as Record<string, unknown>);
  });
const find = (plural: string, literal: string, variables: Record<string, unknown>, implicitLive: boolean) => {
  const filter = parseFilter(literal, variables) as Record<string, unknown>;
  const withDeleted = literal.includes('deletedAt');
  return [...(tables[plural] ?? new Map()).values()].filter((row) => (!implicitLive || withDeleted || !row.deletedAt) && matches(row, filter));
};
// The text between the parentheses of `name(` that holds `filter:`, balanced.
const filterOf = (query: string, from: number) => {
  const start = query.indexOf('filter:', from) + 'filter:'.length;
  let depth = 0;
  for (let i = start; i < query.length; i++) {
    if (query[i] === '{') depth++;
    if (query[i] === '}' && --depth === 0) return query.slice(start, i + 1);
  }
  throw new Error(`no filter in ${query}`);
};
const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);

const answer = (query: string, variables: Record<string, unknown>) => {
  if (query.includes('objects(paging')) return { objects: { edges: objects.map((node) => ({ node })) } };
  let m = /mutation[^{]*\{\s*create(\w+)\(data: \$data\)/.exec(query);
  if (m) {
    const plural = lowerFirst(m[1]);
    const rows = variables.data as Row[];
    if (rows.length > MAX_ROWS) throw new Error('too many records');
    tables[plural] ??= new Map();
    if (rows.some((r) => tables[plural].has(r.id))) throw new Error('A duplicate entry was detected');
    for (const r of rows) tables[plural].set(r.id, { deletedAt: null, createdAt: tick(), updatedAt: tick(), ...r });
    return { [`create${m[1]}`]: rows.map((r) => ({ id: r.id })) };
  }
  m = /mutation[^{]*\{\s*(update|delete)(\w+)\(/.exec(query);
  if (m) {
    const plural = lowerFirst(m[2]);
    const rows = find(plural, filterOf(query, m.index), variables, false);
    if (rows.length > MAX_ROWS) throw new Error('too many records');
    for (const row of rows) {
      if (m[1] === 'delete') row.deletedAt = tick();
      else Object.assign(row, variables.data, { updatedAt: tick() });
    }
    return { [`${m[1]}${m[2]}`]: rows.map((r) => ({ id: r.id, updatedAt: r.updatedAt })) };
  }
  m = /^\{\s*(\w+)\(filter:/.exec(query.trim());
  if (m && query.includes('totalCount')) return { [m[1]]: { totalCount: find(m[1], filterOf(query, m.index), variables, true).length } };
  m = /\{\s*(\w+)\(first: (\d+)/.exec(query);
  if (!m) throw new Error(`unknown query ${query}`);
  const found = find(m[1], filterOf(query, m.index), variables, true);
  const from = Number(variables.after ?? 0);
  const page = found.slice(from, from + Number(m[2]));
  return {
    [m[1]]: {
      edges: page.map((node) => ({ node: { ...node } })),
      pageInfo: { hasNextPage: from + Number(m[2]) < found.length, endCursor: String(from + Number(m[2])) },
    },
  };
};

const twenty = async (_url: string, init: { body: string }) => {
  const { query, variables = {} } = JSON.parse(init.body);
  requests.push({ query, variables });
  let failAfter = false;
  let failBefore = false;
  let emptyAnswer = false;
  for (const hook of hooks) {
    if (hook.done || !hook.match(query, variables)) continue;
    if (hook.once !== false) hook.done = true;
    hook.before?.();
    failAfter ||= !!hook.failAfter;
    failBefore ||= !!hook.failBefore;
    emptyAnswer ||= !!hook.emptyAnswer;
  }
  if (failBefore) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'refused' }] }) };
  try {
    const data = answer(query, variables);
    if (failAfter) return { ok: true, status: 200, json: async () => ({ errors: [{ message: 'killed' }] }) };
    if (emptyAnswer) return { ok: true, status: 200, json: async () => ({ data: Object.fromEntries(Object.keys(data).map((k) => [k, []])) }) };
    return { ok: true, status: 200, json: async () => ({ data }) };
  } catch (error) {
    return { ok: true, status: 200, json: async () => ({ errors: [{ message: (error as Error).message }] }) };
  }
};

const phones = (number: string | null, ...additional: string[]) => ({
  primaryPhoneNumber: number,
  primaryPhoneCallingCode: number ? '+20' : null,
  primaryPhoneCountryCode: number ? 'EG' : null,
  additionalPhones: additional.map((n) => ({ number: n, callingCode: '+20', countryCode: 'EG' })),
});
const addPerson = (id: string, createdAt: string, over: Record<string, unknown> = {}) =>
  tables.people.set(id, {
    id,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    name: { firstName: '', lastName: '' },
    phones: phones('1099990071'),
    emails: { primaryEmail: null, additionalEmails: null },
    city: null,
    jobTitle: null,
    buyerStage: null,
    brokerLikelihood: null,
    companyId: null,
    referredById: null,
    sellFirstLeadId: null,
    mergedIntoId: null,
    inLeadsGroup: false,
    brokerStatus: null,
    avatarFile: [],
    ...over,
  });
const add = (plural: string, row: Row) => (tables[plural] ??= new Map()).set(row.id, { deletedAt: null, updatedAt: '2026-01-01T00:00:00.000Z', ...row });

const K = 'k0000000-0000-4000-8000-000000000001';
const D = 'd0000000-0000-4000-8000-000000000002';
const C = 'c0000000-0000-4000-8000-000000000003';

beforeEach(() => {
  objects = baseObjects();
  clock = Date.parse('2026-12-13T11:00:00.000Z');
  requests = [];
  hooks = [];
  tables = { people: new Map(), calls: new Map(), noteTargets: new Map(), timelineActivities: new Map(), opsEvents: new Map(), notes: new Map() };
  vi.stubGlobal('fetch', twenty);
});
afterEach(() => vi.unstubAllGlobals());

const approvals = () => {
  const rows = [...tables.people.values()].filter((p) => !p.deletedAt);
  return rows.flatMap((keeper) => rows.map((duplicate) => ({
    keeperId: keeper.id, duplicateId: duplicate.id,
    keeperVersion: String(keeper.updatedAt), duplicateVersion: String(duplicate.updatedAt),
  })));
};
const nightly = () => runPersonMerge(createApi(), { now: NOW, since: null, maxClusters: 200, budgetMs: 60_000 }, undefined, approvals());
const recent = () => runPersonMerge(createApi(), { now: NOW, since: new Date(NOW.getTime() - 15 * 60_000), maxClusters: 20, budgetMs: 60_000 }, undefined, approvals());

// The two sample people of the verify step: A made first (UI, phone typed nationally), B later with +20.
const sample = () => {
  addPerson(K, '2026-01-01T00:00:00.000Z', {
    name: { firstName: 'هالة', lastName: 'تجربة' },
    phones: phones('1099990071'),
    jobTitle: 'مهندسة',
    brokerLikelihood: 'LOW',
  });
  addPerson(D, '2026-06-01T00:00:00.000Z', {
    name: { firstName: 'Hala', lastName: 'Probe' },
    phones: { ...phones('1099990071'), primaryPhoneCountryCode: '' },
    city: 'دسوق',
    jobTitle: 'محاسبة',
    buyerStage: 'QUALIFIED',
    brokerLikelihood: 'HIGH',
    emails: { primaryEmail: 'hala@probe.example', additionalEmails: null },
  });
  addPerson(C, '2026-07-01T00:00:00.000Z', { phones: phones('1099990072') });
  add('calls', { id: 'call-k', personId: K });
  add('calls', { id: 'call-d', personId: D });
  add('calls', { id: 'call-d-trashed', personId: D, deletedAt: '2026-12-01T00:00:00.000Z' });
  add('noteTargets', { id: 'nt-d', targetPersonId: D, targetCompanyId: null });
  add('timelineActivities', { id: 'ta-d', targetPersonId: D });
  add('opsEvents', { id: 'ev-d', personId: D });
};
// Every table without the stamps a rerun changes, for comparing end states.
const state = () =>
  Object.fromEntries(
    Object.entries(tables).map(([plural, rows]) => [
      plural,
      [...rows.values()]
        .map(({ updatedAt: _u, createdAt: _c, deletedAt, ...row }) => ({ ...row, trashed: !!deletedAt }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    ]),
  );

// The merge Note about a duplicate (its id also holds what it records), failing when there is not exactly one.
const mergeNotes = () => [...tables.notes.values()].filter((n) => String(n.title).startsWith('اتدمج'));
const noteOf = (_duplicateId: string) => {
  const found = mergeNotes();
  if (found.length !== 1) throw new Error(`expected one merge Note, found ${found.length}`);
  return found[0];
};

describe('runPersonMerge', () => {
  it.each([null, new Date('2025-01-01')])('leaves shared lines alone without verification (since %s)', async (since) => {
    sample();
    const before = state();
    const result = await runPersonMerge(createApi(), { now: NOW, since, maxClusters: 20, budgetMs: 60_000 });
    expect(result).toMatchObject({ merged: 0, written: 0, skipped: [{ reason: 'unverified' }] });
    expect(state()).toEqual(before);
  });

  it('rejects stale approval before moving any links', async () => {
    sample();
    const verified = approvals();
    tables.people.get(D)!.updatedAt = tick();
    const before = state();
    const result = await runPersonMerge(createApi(), { now: NOW, since: null, maxClusters: 1, budgetMs: 60_000 }, undefined, verified);
    expect(result).toMatchObject({ merged: 0, written: 0, skipped: [{ reason: 'unverified' }] });
    expect(state()).toEqual(before);
  });

  it('merges two people on one phone: references moved, keeper filled, note and event, duplicate trashed', async () => {
    sample();
    const summary = await nightly();

    expect(summary).toMatchObject({ clusters: 1, merged: 1, skipped: [] });
    const d = tables.people.get(D)!;
    expect(d.deletedAt).toBeTruthy();
    expect(d.mergedIntoId).toBe(K);
    expect(tables.people.get(C)!.deletedAt).toBeNull();
    for (const id of ['call-k', 'call-d', 'call-d-trashed']) expect(tables.calls.get(id)!.personId).toBe(K);
    expect(tables.calls.get('call-d-trashed')!.deletedAt).toBeTruthy();
    expect(tables.noteTargets.get('nt-d')!.targetPersonId).toBe(K);
    expect(tables.timelineActivities.get('ta-d')!.targetPersonId).toBe(K);
    expect(tables.opsEvents.get('ev-d')!.personId).toBe(K);

    const k = tables.people.get(K)!;
    expect(k).toMatchObject({ city: 'دسوق', buyerStage: 'QUALIFIED', jobTitle: 'مهندسة', brokerLikelihood: 'LOW' });
    expect(k.emails).toEqual({ primaryEmail: '', additionalEmails: ['hala@probe.example'] });

    const note = noteOf(D);
    expect(note.title).toBe('اتدمج: Hala Probe');
    const markdown = (note.bodyV2 as { markdown: string }).markdown;
    expect(markdown).toContain('⁨Hala Probe⁩');
    expect(markdown).toContain('calls.personId call-d call-d-trashed');
    expect(markdown).toContain('noteTargets.targetPersonId nt-d');
    expect(markdown).toContain('لjobTitle: هنا ⁨مهندسة⁩، وعنده ⁨محاسبة⁩');
    expect(markdown).not.toContain('brokerLikelihood');
    expect(tables.noteTargets.get(uid(`merge.noteTarget.${note.id}`))).toMatchObject({ targetPersonId: K, noteId: note.id });

    const events = [...tables.opsEvents.values()].filter((e) => e.eventType === 'crm.person.merged');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ subjectId: K, personId: K, payload: { duplicateId: D, duplicateName: 'Hala Probe' } });
    expect((events[0].payload as { conflicts: unknown[] }).conflicts).toEqual([
      { field: 'jobTitle', keeperValue: 'مهندسة', value: 'محاسبة' },
      { field: 'name', keeperValue: { firstName: 'هالة', lastName: 'تجربة' }, value: { firstName: 'Hala', lastName: 'Probe' } },
    ]);
  });

  it('links the copied stage to the trigger for the keeper patch, even if a later repoint updates the keeper', async () => {
    sample();
    tables.people.get(K)!.referredById = D;
    let updatedAt = '';
    hooks.push({
      match: (q, v) => q.includes('updatePeople(') && (v.data as Record<string, unknown>).referredById === null,
      before: () => { updatedAt = String(tables.people.get(K)!.updatedAt); },
    });
    expect(await nightly()).toMatchObject({ merged: 1 });
    expect(updatedAt).not.toBe(tables.people.get(K)!.updatedAt);
    const before = {
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', name: null,
      buyerStage: null, sellerStage: null, sellFirstLeadId: null, moneyReadiness: null,
    };
    const after = { ...before, buyerStage: 'QUALIFIED', updatedAt };
    const [copy] = leadStageChanged({ recordId: K, properties: { before, after } });
    const merge = [...tables.opsEvents.values()].find((event) => event.eventType === 'crm.person.merged');
    expect(merge?.payload).toMatchObject({ copiedBuyerStageEventId: copy.id });
  });

  it('does not link a stage already on the keeper when the merge fills other fields', async () => {
    sample();
    tables.people.get(K)!.buyerStage = 'QUALIFIED';
    expect(await nightly()).toMatchObject({ merged: 1 });
    const merge = [...tables.opsEvents.values()].find((event) => event.eventType === 'crm.person.merged');
    expect(merge?.payload).not.toHaveProperty('copiedBuyerStageEventId');
  });

  it('writes nothing on a second run', async () => {
    sample();
    await nightly();
    const after = state();
    const second = await nightly();
    expect(second).toMatchObject({ clusters: 0, merged: 0, written: 0, swept: 0 });
    expect(state()).toEqual(after);
  });

  it('writes in the Note how many rows of each kind moved, what it could not copy, and that the trash keeps 14 days', async () => {
    sample();
    Object.assign(tables.people.get(D)!, { avatarFile: [{ fileId: 'f1', label: 'وش.jpg', extension: 'jpg' }] });
    await nightly();
    const markdown = (noteOf(D).bodyV2 as { markdown: string }).markdown;
    expect(markdown).toContain('اتنقل للشخص ده: 2 مكالمات، 1 ملاحظات');
    expect(markdown).toContain('ما اتنقلش (موجود عنده بس، انقله بإيدك لو محتاجه): لavatarFile');
    expect(markdown).toContain('14 يوم');
  });

  it('takes BROKER and a yes from the duplicate, and fills a referrer the keeper lacks', async () => {
    sample();
    Object.assign(tables.people.get(K)!, { brokerStatus: 'NOT_BROKER' });
    Object.assign(tables.people.get(D)!, { brokerStatus: 'BROKER', inLeadsGroup: true, referredById: C });
    await nightly();
    expect(tables.people.get(K)).toMatchObject({ brokerStatus: 'BROKER', inLeadsGroup: true, referredById: C });
    const markdown = (noteOf(D).bodyV2 as { markdown: string }).markdown;
    expect(markdown).toContain('لbrokerStatus: بقت ⁨BROKER⁩، وكانت هنا ⁨NOT_BROKER⁩');
  });

  it('goes on to the next cluster when one fails, and reports it', async () => {
    sample();
    const P = 'a0000000-0000-4000-8000-00000000000a';
    const Q = 'b0000000-0000-4000-8000-00000000000b';
    addPerson(P, '2026-01-01T00:00:00.000Z', { phones: phones('1099990061') });
    addPerson(Q, '2026-02-01T00:00:00.000Z', { phones: phones('1099990061') });
    add('calls', { id: 'poison', personId: Q });
    hooks.push({ match: (q, v) => q.includes('updateCalls(') && (v.ids as string[] | undefined)?.includes('poison') === true, failBefore: true, once: false });
    const summary = await nightly();
    expect(summary.failed).toEqual([{ keeperId: P, duplicateIds: [Q], error: expect.stringMatching(/refused/) }]);
    expect(tables.people.get(Q)!.deletedAt).toBeNull();
    expect(summary.merged).toBe(1);
    expect(tables.people.get(D)).toMatchObject({ mergedIntoId: K });
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it('waits on a cluster where someone was saved in the last minutes', async () => {
    sample();
    tables.people.get(D)!.updatedAt = new Date(NOW.getTime() - 60_000).toISOString();
    const summary = await nightly();
    expect(summary.skipped).toEqual([{ ids: [K, D], keys: ['+201099990071'], reason: 'settling' }]);
    expect(summary.written).toBe(0);
    expect(tables.people.get(D)!.deletedAt).toBeNull();
  });

  it('leaves a duplicate edited during the merge live, and the next run finishes it', async () => {
    sample();
    hooks.push({
      match: (q, v) => q.includes('updatePeople(') && (v.data as Record<string, unknown> | undefined)?.mergedIntoId === K,
      before: () => Object.assign(tables.people.get(D)!, { city: 'طنطا', updatedAt: tick() }),
    });
    const first = await nightly();
    expect(first.failed).toEqual([expect.objectContaining({ duplicateIds: [D], error: expect.stringMatching(/changed while it was merged/) })]);
    expect(tables.people.get(D)).toMatchObject({ deletedAt: null, mergedIntoId: null });
    const second = await nightly();
    expect(second.failed).toEqual([]);
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it("never extends a verified pair to a third relative", async () => {
    sample();
    const D2 = 'e0000000-0000-4000-8000-00000000000e';
    addPerson(D2, '2026-08-01T00:00:00.000Z', { phones: phones('1099990071'), referredById: D });
    const verified = approvals().filter((pair) => pair.keeperId === K && pair.duplicateId === D);
    const summary = await runPersonMerge(createApi(), { now: NOW, since: null, maxClusters: 1, budgetMs: 60_000 }, undefined, verified);
    expect(summary.merged).toBe(1);
    expect(tables.people.get(D2)).toMatchObject({ mergedIntoId: null, referredById: K, deletedAt: null });
  });

  it('keeps a value the patch replaced in the Note when the run is killed right after the keeper patch', async () => {
    sample();
    Object.assign(tables.people.get(K)!, { brokerStatus: 'NOT_BROKER' });
    Object.assign(tables.people.get(D)!, { brokerStatus: 'BROKER' });
    hooks.push({ match: (q, v) => q.includes('updatePeople(') && (v.ids as string[] | undefined)?.[0] === K, failAfter: true });
    const first = await nightly();
    expect(first.failed).toHaveLength(1);
    expect(tables.people.get(K)!.brokerStatus).toBe('BROKER');
    await nightly();
    expect(mergeNotes().map((n) => (n.bodyV2 as { markdown: string }).markdown).join('\n')).toContain('NOT_BROKER');
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it('counts a trash Twenty answers with no rows as done, as live Twenty does', async () => {
    sample();
    hooks.push({ match: (q) => q.includes('deletePeople('), emptyAnswer: true });
    const summary = await nightly();
    expect(summary.failed).toEqual([]);
    expect(summary.merged).toBe(1);
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it('recovers a marked but live duplicate only through a fresh review with its original keeper', async () => {
    sample();
    const lookup = (body: Record<string, unknown>) =>
      callerLookup.config.handler({ body: { query: '01099990071', ...body } } as Parameters<typeof callerLookup.config.handler>[0]) as Promise<CallerAnswer>;
    const review = async () => {
      const answer = await lookup({ review: 'merge' });
      if (!answer.ok || !answer.revision) throw new Error('Missing merge review');
      return answer.revision;
    };
    const merge = { action: 'merge', keeperId: K, duplicateId: D, confirmed: true, revision: await review() };
    hooks.push({ match: (q) => q.includes('deletePeople('), failBefore: true });
    expect(await lookup(merge)).toMatchObject({ ok: false });
    expect(tables.people.get(D)).toMatchObject({ mergedIntoId: K, deletedAt: null });
    expect(await lookup({})).toMatchObject({ matches: [{ id: K }] });
    expect(await lookup(merge)).toMatchObject({ ok: false });
    tables.people.get(C)!.phones = phones('1099990071');
    const revision = await review();
    expect(await lookup({ ...merge, keeperId: C, revision })).toMatchObject({ ok: false });
    expect(await lookup({ ...merge, revision })).toMatchObject({ savedId: K });
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
    expect(tables.calls.get('call-d')!.personId).toBe(K);
  });

  it('leaves a duplicate edited between its mergedInto and its trash live', async () => {
    sample();
    hooks.push({ match: (q) => q.includes('deletePeople('), before: () => Object.assign(tables.people.get(D)!, { city: 'طنطا', updatedAt: tick() }) });
    const first = await nightly();
    expect(first.failed).toEqual([expect.objectContaining({ duplicateIds: [D], error: expect.stringMatching(/changed before its trash/) })]);
    expect(tables.people.get(D)!.deletedAt).toBeNull();
    await nightly();
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it("merges a keeper whose row an earlier cluster's moves touched in the same run", async () => {
    sample();
    const P = 'm0000000-0000-4000-8000-00000000000f';
    const Q = 'n1000000-0000-4000-8000-0000000000f1';
    // P sorts after K, and its referrer is the duplicate D of the first cluster, so that cluster's moves write P.
    addPerson(P, '2026-01-01T00:00:00.000Z', { phones: phones('1099990061'), referredById: D });
    addPerson(Q, '2026-02-01T00:00:00.000Z', { phones: phones('1099990061'), city: 'كفر الشيخ' });
    const summary = await nightly();
    expect(summary.failed).toEqual([]);
    expect(summary.merged).toBe(2);
    expect(tables.people.get(P)).toMatchObject({ referredById: K, city: 'كفر الشيخ' });
    expect(tables.people.get(Q)!.deletedAt).toBeTruthy();
  });

  it('names in the Note the fields it cannot read', async () => {
    sample();
    objects = objects.map((o) =>
      o.nameSingular === 'person' ? { ...o, fieldsList: [...o.fieldsList, { name: 'mood', label: 'المزاج', type: 'ACTOR', isActive: true, relation: null }] } : o,
    );
    await nightly();
    const markdown = (noteOf(D).bodyV2 as { markdown: string }).markdown;
    expect(markdown).toContain('المزاج');
  });

  it('fails the run when every cluster failed, and not when one merged', () => {
    const base = { clusters: 1, skipped: [], unread: [], written: 0, apiCalls: 0, ms: 0, swept: 0, stopped: false };
    const failed = [{ keeperId: K, duplicateIds: [D], error: 'x' }];
    expect(() => failWhenNothingMerged({ ...base, merged: 0, failed })).toThrow(/every cluster failed/);
    expect(() => failWhenNothingMerged({ ...base, merged: 1, failed })).not.toThrow();
    expect(() => failWhenNothingMerged({ ...base, merged: 0, failed: [] })).not.toThrow();
  });

  it('ends a run stopped after a failed cluster and before any merge as stopped, not failed', async () => {
    const P = 'a0000000-0000-4000-8000-00000000000a';
    const Q = 'b0000000-0000-4000-8000-00000000000b';
    addPerson(P, '2026-01-01T00:00:00.000Z', { phones: phones('1099990061') });
    addPerson(Q, '2026-02-01T00:00:00.000Z', { phones: phones('1099990061') });
    addPerson(K, '2026-03-01T00:00:00.000Z', { phones: phones('1099990071') });
    addPerson(D, '2026-04-01T00:00:00.000Z', { phones: phones('1099990071') });
    add('calls', { id: 'poison', personId: Q });
    hooks.push({ match: (q, v) => q.includes('updateCalls(') && (v.ids as string[] | undefined)?.includes('poison') === true, failBefore: true, once: false });
    // أوقف pressed while the first cluster ran.
    let steps = 0;
    const run: Run = { step: () => void steps++, get stopRequested() { return steps >= 2; }, throwIfStopped: () => {} };

    const summary = await runPersonMerge(createApi(), { now: NOW, since: null, maxClusters: 200, budgetMs: 60_000 }, run, approvals());

    expect(summary).toMatchObject({ merged: 0, stopped: true, failed: [{ keeperId: P, duplicateIds: [Q], error: expect.stringMatching(/refused/) }] });
    expect(tables.people.get(D)!.deletedAt).toBeNull();
    expect(() => failWhenNothingMerged(summary)).not.toThrow();
  });

  it('stops before the trash when the event cannot be written, and the next run writes it once', async () => {
    sample();
    hooks.push({ match: (q) => q.includes('createOpsEvents('), failBefore: true });
    const first = await nightly();
    expect(first.failed).toEqual([expect.objectContaining({ error: expect.stringMatching(/merge event/) })]);
    expect(tables.people.get(D)).toMatchObject({ deletedAt: null, mergedIntoId: null });
    await nightly();
    expect([...tables.opsEvents.values()].filter((e) => e.eventType === 'crm.person.merged')).toHaveLength(1);
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it.each([
    ['formatted', '010 9999 0071'],
    ['in Arabic digits', '٠١٠٩٩٩٩٠٠٧١'],
  ])('finds an old person whose phone is stored %s', async (_, stored) => {
    addPerson(K, '2025-01-01T00:00:00.000Z', { phones: { ...phones(null), primaryPhoneNumber: stored, primaryPhoneCallingCode: '+20' } });
    addPerson(D, '2026-12-13T11:50:00.000Z', { phones: phones('1099990071'), updatedAt: '2026-12-13T11:50:00.000Z' });
    const summary = await recent();
    expect(summary.merged).toBe(1);
    expect(tables.people.get(D)!.mergedIntoId).toBe(K);
  });

  it('moves 450 references 200 at a time', async () => {
    sample();
    for (let i = 0; i < 450; i++) add('calls', { id: `bulk-${i}`, personId: D });
    await nightly();
    expect([...tables.calls.values()].filter((c) => c.personId === D)).toEqual([]);
    const updates = requests.filter((r) => r.query.includes('updateCalls'));
    expect(updates.length).toBeGreaterThanOrEqual(3);
    for (const u of updates) expect((u.variables.ids as string[]).length).toBeLessThanOrEqual(MAX_ROWS);
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it('leaves the duplicate live when a reference is still there after moving them', async () => {
    sample();
    // A call attached to the duplicate between the move and the re-read.
    hooks.push({ match: (q) => q.includes('calls(filter: { personId: { in: ["d0000000'), before: () => add('calls', { id: 'late', personId: D }) });
    const summary = await nightly();
    expect(summary.failed).toEqual([{ keeperId: K, duplicateIds: [D], error: expect.stringMatching(/still referenced.*calls\.personId \(1\)/) }]);
    expect(tables.people.get(D)!.deletedAt).toBeNull();
    expect(tables.people.get(D)!.mergedIntoId).toBeNull();
    // The next run finishes it.
    await nightly();
    expect(tables.calls.get('late')!.personId).toBe(K);
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
  });

  it('skips a cluster whose keeper changed since it was read, and never overwrites the edit', async () => {
    sample();
    hooks.push({
      match: (q) => q.includes('updatePeople(filter: { id: { in: $ids }, and:'),
      before: () => Object.assign(tables.people.get(K)!, { city: 'طنطا', updatedAt: tick() }),
    });
    const summary = await nightly();
    expect(summary.merged).toBe(0);
    expect(tables.people.get(K)!.city).toBe('طنطا');
    expect(tables.people.get(D)!.deletedAt).toBeNull();
    expect(tables.calls.get('call-d')!.personId).toBe(D);
    // The next run plans from the edit: city now differs, so its own Note records the duplicate's city.
    await nightly();
    expect(tables.people.get(K)!.city).toBe('طنطا');
    expect(tables.people.get(D)!.deletedAt).toBeTruthy();
    expect(mergeNotes().some((n) => (n.bodyV2 as { markdown: string }).markdown.includes('دسوق'))).toBe(true);
  });

  const steps: [string, (q: string, v: Record<string, unknown>) => boolean][] = [
    ['the keeper patch', (q) => q.includes('updatePeople(filter: { id: { in: $ids }, and:')],
    ['the note', (q) => q.includes('createNotes(')],
    ['the note target', (q) => q.includes('createNoteTargets(')],
    ['moving calls', (q) => q.includes('updateCalls(')],
    ['moving morph targets', (q) => q.includes('updateTimelineActivities(')],
    ['setting mergedInto', (q, v) => q.includes('updatePeople(') && (v.data as Record<string, unknown> | undefined)?.mergedIntoId !== undefined],
    ['the trash', (q) => q.includes('deletePeople(')],
  ];
  it.each(steps)('ends in the same state when killed after %s and run again', async (step, match) => {
    const start = clock;
    sample();
    await nightly();
    const clean = state();
    // A restart between the keeper write and the merge event has no proof of which edit copied the stage.
    if (['the keeper patch', 'moving calls', 'moving morph targets'].includes(step)) {
      const merge: Row = clean.opsEvents.find((row: Row) => row.eventType === 'crm.person.merged')!;
      delete (merge.payload as Record<string, unknown>).copiedBuyerStageEventId;
    }

    clock = start;
    tables = { people: new Map(), calls: new Map(), noteTargets: new Map(), timelineActivities: new Map(), opsEvents: new Map(), notes: new Map() };
    sample();
    hooks = [{ match, failAfter: true }];
    expect((await nightly()).failed).toEqual([expect.objectContaining({ error: expect.stringMatching(/killed/) })]);
    await nightly();
    const end = state();
    expect(end).toEqual(clean);
    expect(await nightly()).toMatchObject({ written: 0 });
  });

  it('covers a relation field added later with no code change', async () => {
    sample();
    objects[0].fieldsList.push(oneToMany('gadgets', 'gadget', 'gadgets', 'holder'));
    objects.push({ nameSingular: 'gadget', namePlural: 'gadgets', isActive: true, fieldsList: [manyToOne('holder', 'person', 'people', 'gadgets')] });
    add('gadgets', { id: 'g1', holderId: D });
    await nightly();
    expect(tables.gadgets.get('g1')!.holderId).toBe(K);
  });

  it('clears a referredBy that would point the keeper at itself, keeps a sellFirstLead self-link, and says so', async () => {
    sample();
    Object.assign(tables.people.get(K)!, { referredById: D, sellFirstLeadId: D });
    addPerson('x0000000-0000-4000-8000-000000000009', '2026-02-01T00:00:00.000Z', { phones: phones('1099990079'), referredById: D });
    await nightly();
    expect(tables.people.get(K)).toMatchObject({ referredById: null, sellFirstLeadId: K });
    expect(tables.people.get('x0000000-0000-4000-8000-000000000009')!.referredById).toBe(K);
    const markdown = (noteOf(D).bodyV2 as { markdown: string }).markdown;
    expect(markdown).toContain('اتشال «لreferredBy»');
    expect(markdown).not.toContain('اتشال «لsellFirstLead»');
  });

  it("leaves the duplicate's own links on it, and collapses earlier merges into the keeper", async () => {
    sample();
    Object.assign(tables.people.get(D)!, { referredById: C });
    addPerson('old00000-0000-4000-8000-000000000008', '2025-01-01T00:00:00.000Z', {
      phones: phones('1099990078'),
      mergedIntoId: D,
      deletedAt: '2026-11-01T00:00:00.000Z',
    });
    await nightly();
    expect(tables.people.get(D)!.referredById).toBe(C);
    expect(tables.people.get('old00000-0000-4000-8000-000000000008')!.mergedIntoId).toBe(K);
  });

  it('moves a reference that reached a merged person after its merge (the sweep)', async () => {
    sample();
    await nightly();
    add('calls', { id: 'after', personId: D });
    const summary = await nightly();
    expect(summary.swept).toBe(1);
    expect(tables.calls.get('after')!.personId).toBe(K);
  });

  it('reports a cluster over the cap and merges none of it', async () => {
    for (let i = 0; i < 6; i++) addPerson(`p${i}000000-0000-4000-8000-00000000000${i}`, `2026-01-0${i + 1}T00:00:00.000Z`, { phones: phones('1099990077') });
    const summary = await nightly();
    expect(summary.merged).toBe(0);
    expect(summary.skipped).toHaveLength(1);
    expect(summary.skipped[0]).toMatchObject({ reason: 'too-big', keys: ['+201099990077'] });
    expect([...tables.people.values()].every((p) => !p.deletedAt)).toBe(true);
  });

  it('finds, for a person changed lately, an old person on the same phone typed another way', async () => {
    addPerson(K, '2025-01-01T00:00:00.000Z', { phones: phones(null, '1099990071'), updatedAt: '2025-01-01T00:00:00.000Z' });
    addPerson(D, '2026-12-13T11:55:00.000Z', { phones: phones('01099990071'), updatedAt: '2026-12-13T11:55:00.000Z' });
    addPerson(C, '2025-01-01T00:00:00.000Z', { phones: phones('1099990072'), updatedAt: '2025-01-01T00:00:00.000Z' });
    const summary = await recent();
    expect(summary.merged).toBe(1);
    expect(tables.people.get(D)!.mergedIntoId).toBe(K);
    expect(tables.people.get(C)!.deletedAt).toBeNull();
  });
});

describe('noteMarkdown', () => {
  it('should name a field some role may not read without its values', () => {
    const markdown = noteMarkdown({
      duplicateName: 'Hala',
      keys: ['+201099990001'],
      conflicts: [
        { field: 'priceWanted', keeperValue: { amountMicros: 2_000_000_000_000, currencyCode: 'EGP' }, fromId: 'd', value: { amountMicros: 1_500_000_000_000, currencyCode: 'EGP' } },
        { field: 'jobTitle', keeperValue: 'a', fromId: 'd', value: 'b', replaced: true },
      ],
      notCopied: [],
      labels: new Map([['priceWanted', 'السعر اللي عايزه']]),
      hidden: new Set(['priceWanted']),
      clearedSelfLinks: [],
      moved: [],
    });
    expect(markdown).toContain('السعر اللي عايزه: كانت مختلفة');
    expect(markdown).not.toMatch(/2,000,000|1,500,000|2000000|1500000/);
    expect(markdown).toContain('jobTitle: بقت');
  });
});
