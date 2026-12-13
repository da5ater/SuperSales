// One person per phone (#64), the reads and writes around the pure rules in src/jobs/person-merge.ts. Twenty's own
// mergePeople is not used: it re-points only plain relations (not the morph ones behind the Timeline, Notes, Tasks
// and Files), logs a failed re-point and goes on, then destroys the duplicate. Here nothing is destroyed:
//
// 1. The keeper takes what it lacks, guarded on the updatedAt it was read with (a person edited meanwhile is left
//    for the next run).
// 2. A Note on the keeper, under a fixed id, lists the duplicate's name and every value that differed.
// 3. Every row of every object that points at the duplicate, trashed rows included, is moved to the keeper, 200 at
//    a time. The relations come from the metadata API, so a new relation field is covered with no code change.
// 4. A re-read finds none left, or the run throws and the duplicate stays live.
// 5. The duplicate gets mergedInto and goes to the trash.
//
// Each step repeats safely: a run killed after any of them still sees the duplicate live and sharing the phone,
// plans the same merge and finishes it.
import { personMerged } from 'src/command-center/crm/merge-events';
import { emitFromJob, isolate } from 'src/command-center/emit';
import { MODULES } from 'src/command-center/registry';
import { uid } from 'src/ids';
import { chunks, createOnce, type createApi, MAX_ROWS, WITH_DELETED } from 'src/jobs/api';
import { byAge, type Conflict, clusters, describeValue, MAX_CLUSTER, type MergePlan, type PersonIn, planMerges } from 'src/jobs/person-merge';
import { keySuffix, phoneKeys, type Phones } from 'src/jobs/phone';

type Api = ReturnType<typeof createApi>;

// The metadata this job reads: every object with its full field list (nested `fields` pages cap at a few).
export type MetaField = {
  name: string;
  label?: string;
  type: string;
  isActive: boolean | null;
  isSystem?: boolean | null;
  settings?: { relationType?: string; joinColumnName?: string } | null;
  relation: {
    type: string;
    targetObjectMetadata: { nameSingular: string; namePlural: string };
    targetFieldMetadata: { name: string };
  } | null;
};
export type MetaObject = { nameSingular: string; namePlural: string; isActive: boolean | null; fieldsList: MetaField[] };

export const META_QUERY = `{ objects(paging: { first: 1000 }, filter: {}) { edges { node { nameSingular namePlural isActive
  fieldsList { name label type isActive isSystem settings
    relation { type targetObjectMetadata { nameSingular namePlural } targetFieldMetadata { name } } } } } } }`;

// A field of some object that points at one Person: rows are found and moved by its join column.
export type PersonRef = { singular: string; plural: string; field: string; joinColumn: string };

// References that stay on the duplicate (in the trash) because the app cannot update them. Empty: the live check
// (#64) found every referencing object writable. An entry here is reported, never skipped silently.
export const STAYS_ON_DUPLICATE = new Set<string>();

// Person self-relations that may point a person at themselves after a merge. sellFirstLead is "often the buyer
// themselves, as a seller lead" (person-sell-first-lead.field.ts); any other self-link that would become K→K
// (referredBy, mergedInto) is cleared and the Note says so.
export const SELF_LOOP_ALLOWED = new Set(['sellFirstLead']);

const capitalize = (name: string) => name[0].toUpperCase() + name.slice(1);

// Every active relation that points at a Person, from Person's own one-to-many fields: each names the object and
// the field on the other side. A morph group (the Timeline, Notes, Tasks, Files targets) names its group (`target`);
// its Person member is Twenty's morph name `<group>Person`, which must exist as a MORPH_RELATION there.
export const discoverPersonRefs = (objects: readonly MetaObject[]): PersonRef[] => {
  const byName = new Map(objects.map((o) => [o.nameSingular, o]));
  const person = byName.get('person');
  if (!person) throw new Error('the metadata has no person object');

  const refs = person.fieldsList.flatMap((field): PersonRef[] => {
    if (!field.isActive || field.relation?.type !== 'ONE_TO_MANY') return [];
    const { nameSingular, namePlural } = field.relation.targetObjectMetadata;
    const object = byName.get(nameSingular);
    if (!object) throw new Error(`person.${field.name} points at ${nameSingular}, which the metadata does not list`);
    if (object.isActive === false) return [];
    const group = field.relation.targetFieldMetadata.name;
    const plain = object.fieldsList.find((f) => f.name === group && f.type === 'RELATION');
    const morph = object.fieldsList.find((f) => f.name === `${group}Person` && f.type === 'MORPH_RELATION');
    const target = plain ?? morph;
    if (!target) throw new Error(`person.${field.name}: ${nameSingular} has no relation ${group} or morph ${group}Person`);
    if (target.isActive === false) return [];
    return [{ singular: nameSingular, plural: namePlural, field: target.name, joinColumn: target.settings?.joinColumnName ?? `${target.name}Id` }];
  });
  return [...new Map(refs.map((r) => [`${r.plural}.${r.joinColumn}`, r])).values()].sort((a, b) =>
    `${a.plural}.${a.joinColumn}` < `${b.plural}.${b.joinColumn}` ? -1 : 1,
  );
};

// What a Person field is read as, by type. A type not here (files, actor, position, search vector) is not
// merged: it stays on the duplicate in the trash.
const SELECTION: Record<string, string> = {
  TEXT: '',
  NUMBER: '',
  NUMERIC: '',
  BOOLEAN: '',
  DATE: '',
  DATE_TIME: '',
  SELECT: '',
  MULTI_SELECT: '',
  RATING: '',
  ARRAY: '',
  FULL_NAME: '{ firstName lastName }',
  LINKS: '{ primaryLinkUrl primaryLinkLabel secondaryLinks }',
  CURRENCY: '{ amountMicros currencyCode }',
  ADDRESS: '{ addressStreet1 addressStreet2 addressCity addressState addressCountry addressPostcode addressLat addressLng }',
  RICH_TEXT: '{ blocknote markdown }',
  RICH_TEXT_V2: '{ blocknote markdown }',
};
// Read and written apart from the planner's fields, or never merged.
const OWN_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position', 'searchVector', 'phones', 'emails']);

// A Person field the planner merges: its name in the patch, what to select, and its Arabic label for the Note.
export type PersonField = { name: string; select: string; label: string };

// Person's own fields to merge, from the metadata: every active non-system field of a known type, and each
// link to one record of another object (company, office...) by its id column. Links to another person are the
// duplicate's own (who referred them): they stay on it in the trash.
export const personFields = (objects: readonly MetaObject[]): PersonField[] => {
  const person = objects.find((o) => o.nameSingular === 'person');
  if (!person) throw new Error('the metadata has no person object');
  return person.fieldsList
    .flatMap((f): PersonField[] => {
      if (!f.isActive || f.isSystem || OWN_FIELDS.has(f.name)) return [];
      const label = f.label ?? f.name;
      if (f.type === 'RELATION') {
        const toOne = f.relation?.type === 'MANY_TO_ONE' && f.relation.targetObjectMetadata.nameSingular !== 'person';
        const column = f.settings?.joinColumnName ?? `${f.name}Id`;
        return toOne ? [{ name: column, select: column, label }] : [];
      }
      return f.type in SELECTION ? [{ name: f.name, select: `${f.name} ${SELECTION[f.type]}`.trim(), label }] : [];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
};

// The Person fields the merge fills although crm.module lists them as writes: they are a person's stages, set by
// hand. crm.module lists them so the lead.stage_changed trigger declares that it follows them (manifest.spec).
export const MERGE_FILLS = new Set(['buyerStage', 'sellerStage']);

// Fields the app's jobs compute (any module's `person.*` writes, minus what the merge itself fills): never
// copied or reported, the jobs recompute them for the keeper.
export const jobFields = (): Set<string> =>
  new Set(
    MODULES.flatMap((m) => m.writes as readonly string[])
      .filter((w) => w.startsWith('person.'))
      .map((w) => w.slice('person.'.length))
      .filter((field) => field !== '*' && !MERGE_FILLS.has(field)),
  );

const PHONES = 'phones { primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }';
const LIGHT = `id createdAt updatedAt ${PHONES}`;
type Light = { id: string; createdAt: string; updatedAt: string; phones: Phones };

const fullName = (name: unknown) => {
  const n = (name ?? {}) as { firstName?: string | null; lastName?: string | null };
  return `${n.firstName ?? ''} ${n.lastName ?? ''}`.trim();
};

// The merge Note on the keeper: the duplicate's name and phone, each value that differed (the keeper's stayed),
// and each self-link cleared. Names inside isolate(), so a Latin name keeps its place in the Arabic line.
export const noteMarkdown = (input: {
  duplicateName: string;
  keys: readonly string[];
  conflicts: readonly Conflict[];
  labels: ReadonlyMap<string, string>;
  clearedSelfLinks: readonly string[];
}) => {
  const who = input.duplicateName ? isolate(input.duplicateName) : 'شخص من غير اسم';
  const lines = [`اتدمج هنا ${who} لأن ليهم نفس رقم التليفون (${input.keys.map(isolate).join('، ')}). نسخته القديمة في سلة المحذوفات.`];
  if (input.conflicts.length) {
    lines.push('', 'قيم كانت مختلفة (فضلت قيمة الشخص ده، ودي اللي كانت عنده):');
    for (const c of input.conflicts) {
      lines.push(`- ${input.labels.get(c.field) ?? c.field}: هنا ${isolate(describeValue(c.keeperValue))}، وعنده ${isolate(describeValue(c.value))}`);
    }
  }
  for (const field of input.clearedSelfLinks) {
    lines.push('', `اتشال «${input.labels.get(field) ?? field}» لأنه كان هيشاور على الشخص نفسه بعد الدمج.`);
  }
  return lines.join('\n');
};

export type MergeSummary = {
  clusters: number;
  merged: number;
  skipped: { ids: string[]; keys: string[]; reason: string }[];
  written: number;
  apiCalls: number;
  ms: number;
  eventsFailed: number;
  swept: number;
};

type Context = {
  api: Api;
  refs: PersonRef[];
  now: Date;
  labels: Map<string, string>;
  counter: { written: number; eventsFailed: number };
};

const readRefs = async (api: Api, ref: PersonRef, column: string, ids: readonly string[], excludeSelf: string | null) =>
  api.readAll<{ id: string }>(
    ref.plural,
    'id',
    `{ ${column}: { in: ${JSON.stringify(ids)} }${excludeSelf ? `, id: { neq: "${excludeSelf}" }` : ''}, ${WITH_DELETED} }`,
  );

// Moves every row of `ref` that points at `from` to `to`, trashed rows too, 200 per update, until a read finds
// none. A person row that would point at itself (`to` is its own id) is cleared instead, unless SELF_LOOP_ALLOWED;
// the duplicate's own links stay on it. An update that moves nothing while rows remain throws.
const repoint = async (ctx: Context, ref: PersonRef, from: string, to: string) => {
  const isPerson = ref.singular === 'person';
  const mutation = `mutation($ids: [UUID!], $data: ${capitalize(ref.singular)}UpdateInput!) {
    update${capitalize(ref.plural)}(filter: { id: { in: $ids }, ${ref.joinColumn}: { eq: "${from}" } }, data: $data) { id } }`;
  let previous = '';
  for (;;) {
    const page = await ctx.api.gql<Record<string, { edges: { node: { id: string } }[] }>>(
      `{ ${ref.plural}(first: ${MAX_ROWS}, filter: { ${ref.joinColumn}: { eq: "${from}" }${isPerson ? `, id: { neq: "${from}" }` : ''}, ${WITH_DELETED} }) { edges { node { id } } } }`,
    );
    const ids = page[ref.plural].edges.map((e) => e.node.id);
    if (!ids.length) return;
    if (ids.join(',') === previous) throw new Error(`${ref.plural}.${ref.joinColumn} rows ${previous} still point at ${from} after they were moved`);
    previous = ids.join(',');
    const loop = isPerson && !SELF_LOOP_ALLOWED.has(ref.field) ? ids.filter((id) => id === to) : [];
    const groups: [string[], string | null][] = [
      [ids.filter((id) => !loop.includes(id)), to],
      [loop, null],
    ];
    let moved = 0;
    for (const [group, value] of groups) {
      for (const chunk of chunks(group)) {
        const result = await ctx.api.gql<Record<string, { id: string }[]>>(mutation, { ids: chunk, data: { [ref.joinColumn]: value } });
        moved += result[`update${capitalize(ref.plural)}`].length;
      }
    }
    if (!moved) throw new Error(`could not move ${ref.plural}.${ref.joinColumn} rows ${ids.join(',')} from ${from} to ${to}`);
    ctx.counter.written += moved;
  }
};

// The rows still pointing at `id`, per reference (trashed rows included; the person's own links excluded).
const leftovers = async (ctx: Context, id: string) => {
  const left: string[] = [];
  for (const ref of ctx.refs) {
    const rows = await readRefs(ctx.api, ref, ref.joinColumn, [id], ref.singular === 'person' ? id : null);
    if (rows.length) left.push(`${ref.plural}.${ref.joinColumn} (${rows.length})`);
  }
  return left;
};

type Full = PersonIn & { raw: Record<string, unknown> };

// One cluster, as planned. Returns false when the keeper changed since it was read (the guarded patch wrote
// nothing): the cluster waits for the next run.
const mergeCluster = async (ctx: Context, plan: MergePlan, people: ReadonlyMap<string, Full>, selfFields: readonly PersonRef[]) => {
  const keeper = people.get(plan.keeperId)!;
  const { api } = ctx;

  if (Object.keys(plan.patch).length) {
    // updatedAt is read to the millisecond and may be stored finer, so the guard is that millisecond.
    const read = new Date(keeper.updatedAt);
    const guard = `and: [{ updatedAt: { gte: "${read.toISOString()}" } }, { updatedAt: { lt: "${new Date(read.getTime() + 1).toISOString()}" } }]`;
    const result = await api.gql<{ updatePeople: { id: string }[] }>(
      `mutation($ids: [UUID!], $data: PersonUpdateInput!) { updatePeople(filter: { id: { in: $ids }, ${guard} }, data: $data) { id } }`,
      { ids: [keeper.id], data: plan.patch },
    );
    if (!result.updatePeople.length) return false;
    ctx.counter.written += result.updatePeople.length;
  }
  const keeperName = fullName(plan.patch.name ?? keeper.fields.name);

  for (const duplicateId of plan.duplicateIds) {
    const duplicate = people.get(duplicateId)!;
    const duplicateName = fullName(duplicate.fields.name);
    const conflicts = plan.conflicts.filter((c) => c.fromId === duplicateId);
    // The keeper's own self-links to this duplicate that would point at the keeper itself.
    const clearedSelfLinks = selfFields
      .filter((ref) => !SELF_LOOP_ALLOWED.has(ref.field) && keeper.raw[ref.joinColumn] === duplicateId)
      .map((ref) => ref.field);

    const noteId = uid(`merge.note.${keeper.id}.${duplicateId}`);
    const markdown = noteMarkdown({ duplicateName, keys: plan.keys, conflicts, labels: ctx.labels, clearedSelfLinks });
    const note = { id: noteId, title: `اتدمج: ${duplicateName || 'شخص من غير اسم'}`, bodyV2: { markdown } };
    const noteTarget = { id: uid(`merge.noteTarget.${keeper.id}.${duplicateId}`), noteId, targetPersonId: keeper.id };
    ctx.counter.written += await createOnce(api, 'Note', 'Notes', [note]);
    ctx.counter.written += await createOnce(api, 'NoteTarget', 'NoteTargets', [noteTarget]);

    for (const ref of ctx.refs) {
      if (STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) continue;
      await repoint(ctx, ref, duplicateId, keeper.id);
    }
    const left = (await leftovers(ctx, duplicateId)).filter((l) => ![...STAYS_ON_DUPLICATE].some((s) => l.startsWith(`${s} `)));
    if (left.length) throw new Error(`person ${duplicateId} is still referenced after the merge into ${keeper.id}: ${left.join(', ')}`);

    // Before the trash: a run killed after it still finds the duplicate live and writes the event again under the
    // same id, which counts as done.
    const { failed } = await emitFromJob(api, personMerged({ keeperId: keeper.id, keeperName, duplicateId, duplicateName, conflicts, at: ctx.now }));
    ctx.counter.eventsFailed += failed;

    const marked = await api.gql<{ updatePeople: { id: string }[] }>(
      `mutation($ids: [UUID!], $data: PersonUpdateInput!) { updatePeople(filter: { id: { in: $ids } }, data: $data) { id } }`,
      { ids: [duplicateId], data: { mergedIntoId: keeper.id } },
    );
    if (!marked.updatePeople.length) throw new Error(`could not set mergedInto on ${duplicateId}`);
    const trashed = await api.gql<{ deletePeople: { id: string }[] }>(
      `mutation($ids: [UUID!]) { deletePeople(filter: { id: { in: $ids } }) { id } }`,
      { ids: [duplicateId] },
    );
    if (!trashed.deletePeople.length) throw new Error(`could not trash ${duplicateId}`);
    ctx.counter.written += 2;
  }
  return true;
};

// The live people sharing a phone with anyone changed since `since`, found by the national-number suffix and
// checked by key, following each found person's other phones until no new key turns up or `cap` people.
const recentCandidates = async (api: Api, since: Date, cap: number): Promise<Light[]> => {
  const found = new Map<string, Light>();
  for (const p of await api.readAll<Light>('people', LIGHT, `{ updatedAt: { gte: "${since.toISOString()}" } }`)) found.set(p.id, p);
  const searched = new Set<string>();
  for (;;) {
    const keys = [...new Set([...found.values()].flatMap((p) => phoneKeys(p.phones)))].filter((k) => !searched.has(k));
    if (!keys.length || found.size > cap) break;
    for (const batch of chunks(keys, 10)) {
      batch.forEach((k) => searched.add(k));
      const or = batch.flatMap((k) => [
        `{ phones: { primaryPhoneNumber: { like: ${JSON.stringify(`%${keySuffix(k)}`)} } } }`,
        `{ phones: { additionalPhones: { like: ${JSON.stringify(`%${keySuffix(k)}%`)} } } }`,
      ]);
      for (const p of await api.readAll<Light>('people', LIGHT, `{ or: [${or.join(', ')}] }`)) {
        if (phoneKeys(p.phones).some((k) => batch.includes(k))) found.set(p.id, p);
      }
    }
  }
  return [...found.values()];
};

// Trashed people already merged whose references came back (a row attached to them after the merge): moved to
// the person they were merged into, following a chain to its live end.
const sweep = async (ctx: Context) => {
  const merged = await ctx.api.readAll<{ id: string; mergedIntoId: string }>(
    'people',
    'id mergedIntoId',
    '{ mergedIntoId: { is: NOT_NULL }, deletedAt: { is: NOT_NULL } }',
  );
  if (!merged.length) return 0;
  const into = new Map(merged.map((m) => [m.id, m.mergedIntoId]));
  const finalOf = (id: string) => {
    let target = into.get(id)!;
    for (let hops = 0; into.has(target) && hops < 50; hops++) target = into.get(target)!;
    return target;
  };
  const referenced = new Set<string>();
  for (const ref of ctx.refs) {
    if (STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) continue;
    for (const chunk of chunks([...into.keys()])) {
      const rows = await ctx.api.readAll<Record<string, string>>(ref.plural, `id ${ref.joinColumn}`, `{ ${ref.joinColumn}: { in: ${JSON.stringify(chunk)} }, ${WITH_DELETED} }`);
      // As in a merge, every row moves but a person's link to itself (repoint leaves those).
      for (const row of rows) if (!(ref.singular === 'person' && row.id === row[ref.joinColumn])) referenced.add(row[ref.joinColumn]);
    }
  }
  const before = ctx.counter.written;
  for (const id of [...referenced].sort()) {
    for (const ref of ctx.refs) if (!STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) await repoint(ctx, ref, id, finalOf(id));
  }
  return ctx.counter.written - before;
};

// `since` null: every live person (nightly). Otherwise people changed since then and whoever shares a phone with
// them. At most `maxClusters` merges per run, and none started after `budgetMs`.
export const runPersonMerge = async (
  api: Api,
  { now, since, maxClusters, budgetMs }: { now: Date; since: Date | null; maxClusters: number; budgetMs: number },
): Promise<MergeSummary> => {
  const started = Date.now();
  const objects = (await api.metadata<{ objects: { edges: { node: MetaObject }[] } }>(META_QUERY)).objects.edges.map((e) => e.node);
  const refs = discoverPersonRefs(objects);
  const fields = personFields(objects);
  const selfFields = refs.filter((r) => r.singular === 'person');
  const ctx: Context = {
    api,
    refs,
    now,
    // Every Person field's label, by field name and by id column, for the Note.
    labels: new Map(
      objects
        .find((o) => o.nameSingular === 'person')!
        .fieldsList.flatMap((f) => [[f.name, f.label ?? f.name] as const, ...(f.settings?.joinColumnName ? [[f.settings.joinColumnName, f.label ?? f.name] as const] : [])]),
    ),
    counter: { written: 0, eventsFailed: 0 },
  };

  const light =
    since === null ? await api.readAll<Light>('people', LIGHT) : await recentCandidates(api, since, maxClusters * (MAX_CLUSTER + 1));
  const ids = clusters(light).flatMap((c) => c.members.map((m) => m.id));
  const selection = ['id createdAt updatedAt', PHONES, 'emails { primaryEmail additionalEmails }', ...fields.map((f) => f.select), ...selfFields.map((r) => r.joinColumn)];
  const rows = await api.readWhereIn<Record<string, unknown>>('people', [...new Set(selection)].join(' '), 'id', ids);
  const people = new Map<string, Full>(
    rows.map((raw) => [
      raw.id as string,
      {
        id: raw.id as string,
        createdAt: raw.createdAt as string,
        updatedAt: raw.updatedAt as string,
        phones: raw.phones as Phones,
        emails: raw.emails as PersonIn['emails'],
        fields: Object.fromEntries(fields.map((f) => [f.name, raw[f.name] ?? null])),
        raw,
      },
    ]),
  );

  const { plans, skipped } = planMerges([...people.values()].sort(byAge), { jobFields: jobFields() });
  let merged = 0;
  let done = 0;
  for (const plan of plans) {
    if (done >= maxClusters || Date.now() - started > budgetMs) break;
    done++;
    if (await mergeCluster(ctx, plan, people, selfFields)) merged += plan.duplicateIds.length;
  }
  const swept = Date.now() - started > budgetMs ? 0 : await sweep(ctx);

  return {
    clusters: plans.length,
    merged,
    skipped,
    written: ctx.counter.written,
    apiCalls: api.calls(),
    ms: Date.now() - started,
    eventsFailed: ctx.counter.eventsFailed,
    swept,
  };
};
