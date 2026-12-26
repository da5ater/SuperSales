// One person per phone (#64), the reads and writes around the pure rules in src/jobs/person-merge.ts. Twenty's own
// mergePeople is not used: it re-points only plain relations (not the morph ones behind the Timeline, Notes, Tasks
// and Files), logs a failed re-point and goes on, then destroys the duplicate. Here nothing is destroyed:
//
// 1. The keeper takes what it lacks, guarded on the updatedAt it was read with (a person edited meanwhile is left
//    for the next run).
// 2. A Note on the keeper, under a fixed id, lists the duplicate's name, every value that differed or could not be
//    copied, and how many rows of each kind move.
// 3. Every row of every object that points at the duplicate, trashed rows included, is moved to the keeper, 200 at
//    a time. The relations come from the metadata API, so a new relation field is covered with no code change.
// 4. A re-read finds none left, or the cluster stops there and the duplicate stays live.
// 5. The merge event, then the duplicate gets mergedInto and goes to the trash, both guarded on its updatedAt.
//
// Each step repeats safely: a run killed after any of them still sees the duplicate live and sharing the phone,
// plans the same merge and finishes it. One cluster that fails is reported and the run goes on to the next.
import { personMerged } from 'src/command-center/crm/merge-events';
import { emitFromJob, isolate } from 'src/command-center/emit';
import { PERSON, PERSON_B60, uid } from 'src/ids';
import { chunks, createOnce, type createApi, MAX_ROWS, WITH_DELETED } from 'src/jobs/api';
import {
  byAge,
  type Conflict,
  clusters,
  describeValue,
  type FieldKind,
  MAX_CLUSTER,
  type MergePlan,
  type PersonIn,
  planMerges,
} from 'src/jobs/person-merge';
import { keySuffixes, phoneKeys, type Phones } from 'src/jobs/phone';
import { RESTRICTED_FIELDS } from 'src/roles/access';
import { NO_RUN, type Run } from 'src/running/track';

// Person field names some seat may not read; PERSON and PERSON_B60 are keyed by field name.
const RESTRICTED_UIDS = new Set(Object.values(RESTRICTED_FIELDS).flatMap((refs) => refs.map((ref) => ref.field)));
const HIDDEN_PERSON_FIELDS: ReadonlySet<string> = new Set(
  Object.entries({ ...PERSON, ...PERSON_B60 }).flatMap(([name, id]) => (typeof id === 'string' && RESTRICTED_UIDS.has(id) ? [name] : [])),
);

type Api = ReturnType<typeof createApi>;

// The metadata this job reads: every object with its full field list (nested `fields` pages cap at a few). A morph
// group (attachment.target, noteTarget.target, …) is one MORPH_RELATION field whose morphRelations list a member
// per target object, each with its own join column (targetPersonId).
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
  morphRelations?:
    | {
        type: string;
        targetObjectMetadata: { nameSingular: string };
        sourceFieldMetadata: { name: string; settings?: { joinColumnName?: string } | null };
      }[]
    | null;
};
export type MetaObject = {
  nameSingular: string;
  namePlural: string;
  labelPlural?: string;
  isActive: boolean | null;
  fieldsList: MetaField[];
};

export const META_QUERY = `{ objects(paging: { first: 1000 }, filter: {}) { edges { node { nameSingular namePlural labelPlural isActive
  fieldsList { name label type isActive isSystem settings
    relation { type targetObjectMetadata { nameSingular namePlural } targetFieldMetadata { name } }
    morphRelations { type targetObjectMetadata { nameSingular } sourceFieldMetadata { name settings } } } } } } }`;

// A field of some object that points at one Person: rows are found and moved by its join column. `label` names
// the rows in the Note.
export type PersonRef = { singular: string; plural: string; field: string; joinColumn: string; label: string };

// References that stay on the duplicate because the app cannot update them. Empty: the live check (#64) found
// every referencing object writable. An entry here is reported, never skipped silently.
export const STAYS_ON_DUPLICATE = new Set<string>();

// Person self-relations that may point a person at themselves after a merge. sellFirstLead is "often the buyer
// themselves, as a seller lead" (person-sell-first-lead.field.ts); any other self-link that would become K→K
// (referredBy, mergedInto) is cleared and the Note says so.
export const SELF_LOOP_ALLOWED = new Set(['sellFirstLead']);

// A cluster with anyone saved this recently waits: a person made with New is saved empty and typed in over the next
// minutes. person-merge-recent looks back 15 minutes every 5, so a person settled at 3 minutes is still in the
// window for two more runs, and the nightly run catches anything later.
export const SETTLE_MINUTES = 3;

// The Person fields the app's jobs recompute from other records, which the merge neither copies nor reports:
// broker-run (likelihood and the three counts, from the Sightings), lead-lifecycle (replySpeed, from the reply
// times), nurture (group, last contact, due, from Calls and stages), stage-gaps (stageMissing, from the keeper's own
// stages and facts: a duplicate's gaps must not be unioned onto it). firstReplyAt is not here: lead-lifecycle only
// fills it while empty and a typed time wins, so it merges as a person's value.
export const COMPUTED_BY_JOBS = new Set([
  'brokerLikelihood',
  'postsSeen',
  'propertiesSeen',
  'groupsSeen',
  'replySpeed',
  'nurtureGroup',
  'lastContactAt',
  'nurtureDueAt',
  'stageMissing',
]);

const capitalize = (name: string) => name[0].toUpperCase() + name.slice(1);

// Every active relation that points at a Person, from Person's own one-to-many fields: each names the object and
// the field on the other side. That field is a plain RELATION, or a morph group whose Person member's join column
// comes from its morphRelations. Anything else throws: a reference is never skipped.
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
    const target = object.fieldsList.find((f) => f.name === group);
    if (!target) throw new Error(`person.${field.name}: ${nameSingular} has no field ${group}`);
    if (target.isActive === false) return [];
    const objectLabel = object.labelPlural ?? namePlural;
    const label = nameSingular === 'person' ? `${objectLabel} (${target.label ?? target.name})` : objectLabel;
    if (target.type === 'RELATION') {
      const joinColumn = target.settings?.joinColumnName ?? `${target.name}Id`;
      return [{ singular: nameSingular, plural: namePlural, field: target.name, joinColumn, label }];
    }
    if (target.type === 'MORPH_RELATION') {
      const member = target.morphRelations?.find((m) => m.targetObjectMetadata.nameSingular === 'person');
      const joinColumn = member?.sourceFieldMetadata.settings?.joinColumnName;
      if (!joinColumn) throw new Error(`person.${field.name}: ${nameSingular}.${group} lists no Person member with a join column`);
      return [{ singular: nameSingular, plural: namePlural, field: joinColumn.replace(/Id$/, ''), joinColumn, label }];
    }
    throw new Error(`person.${field.name}: ${nameSingular}.${group} is a ${target.type}, not a relation`);
  });
  return [...new Map(refs.map((r) => [`${r.plural}.${r.joinColumn}`, r])).values()].sort((a, b) =>
    `${a.plural}.${a.joinColumn}` < `${b.plural}.${b.joinColumn}` ? -1 : 1,
  );
};

const PHONES_SELECTION = '{ primaryPhoneNumber primaryPhoneCountryCode primaryPhoneCallingCode additionalPhones }';

// What a Person field is read as, by type.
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
  PHONES: PHONES_SELECTION,
  EMAILS: '{ primaryEmail additionalEmails }',
};
// Types the merge reads but cannot copy: a duplicate's value is listed in the Note.
const NOTE_ONLY: Record<string, string> = { FILES: '{ fileId label extension }', RAW_JSON: '', UUID: '' };
// Read and written apart from the planner's fields, or never merged.
const OWN_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position', 'searchVector', 'phones', 'emails', 'mergedInto', 'saleResolutionId']);

// A Person field the planner merges: its name in the patch, what to select, its Arabic label for the Note, and how
// it merges when its value's shape does not say.
export type PersonField = { name: string; select: string; label: string; kind?: FieldKind };

// Person's own fields to merge, from the metadata: every active non-system field of a known type, each link to
// one record (another person by PERSON_LINK, any other object as a value) by its id column. `unread` are fields of
// a type the job does not know how to read: the summary names them.
export const personFields = (objects: readonly MetaObject[]): { fields: PersonField[]; unread: string[] } => {
  const person = objects.find((o) => o.nameSingular === 'person');
  if (!person) throw new Error('the metadata has no person object');
  const unread: string[] = [];
  const fields = person.fieldsList
    .flatMap((f): PersonField[] => {
      if (!f.isActive || f.isSystem || OWN_FIELDS.has(f.name)) return [];
      const label = f.label ?? f.name;
      if (f.type === 'RELATION') {
        if (f.relation?.type !== 'MANY_TO_ONE') return [];
        const column = f.settings?.joinColumnName ?? `${f.name}Id`;
        const toPerson = f.relation.targetObjectMetadata.nameSingular === 'person';
        const kind: FieldKind | undefined = toPerson ? (SELF_LOOP_ALLOWED.has(f.name) ? 'PERSON_LINK_SELF' : 'PERSON_LINK') : undefined;
        return [{ name: column, select: column, label, kind }];
      }
      if (f.type in SELECTION) {
        return [{ name: f.name, select: `${f.name} ${SELECTION[f.type]}`.trim(), label, kind: f.type === 'BOOLEAN' ? 'BOOLEAN' : undefined }];
      }
      if (f.type in NOTE_ONLY) return [{ name: f.name, select: `${f.name} ${NOTE_ONLY[f.type]}`.trim(), label, kind: 'NOTE_ONLY' }];
      if (f.type !== 'MORPH_RELATION') unread.push(f.name);
      return [];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  return { fields, unread };
};

const PHONES = `phones ${PHONES_SELECTION}`;
const LIGHT = `id createdAt updatedAt ${PHONES}`;
type Light = { id: string; createdAt: string; updatedAt: string; phones: Phones };

const fullName = (name: unknown) => {
  const n = (name ?? {}) as { firstName?: string | null; lastName?: string | null };
  return `${n.firstName ?? ''} ${n.lastName ?? ''}`.trim();
};

// The merge Note on the keeper: the duplicate's name and phone, each value that differed, each value that could not
// be copied, each self-link cleared and how many rows of each kind moved. Names inside isolate(), so a Latin name
// keeps its place in the Arabic line. `names` gives the people a link field points at.
export const noteMarkdown = (input: {
  duplicateName: string;
  keys: readonly string[];
  conflicts: readonly Conflict[];
  notCopied: readonly string[];
  labels: ReadonlyMap<string, string>;
  names?: ReadonlyMap<string, string>;
  hidden?: ReadonlySet<string>;
  clearedSelfLinks: readonly string[];
  moved: readonly { label: string; count: number }[];
}) => {
  const who = input.duplicateName ? isolate(input.duplicateName) : 'شخص من غير اسم';
  const label = (field: string) => input.labels.get(field) ?? field;
  // A Note is readable by every role, so a field some role may not read (priceWanted for the مندوب) is named
  // without its values; they stay on the duplicate in the trash.
  const isHidden = (field: string) => input.hidden?.has(field) === true;
  const hiddenLine = (field: string) => `- ${label(field)}: كانت مختلفة (القيمة مش ظاهرة للكل، شوفها في نسخته القديمة)`;
  const show = (value: unknown) => isolate(typeof value === 'string' && input.names?.has(value) ? input.names.get(value)! : describeValue(value));
  const lines = [
    `اتدمج هنا ${who} بعد تأكيد إنهم نفس الشخص (${input.keys.map(isolate).join('، ')}). نسخته القديمة في سلة المحذوفات 14 يوم بس، وكل اللي كان عنده هنا أو في الملاحظة دي.`,
  ];
  const kept = input.conflicts.filter((c) => !c.replaced);
  const replaced = input.conflicts.filter((c) => c.replaced);
  if (kept.length) {
    lines.push('', 'قيم كانت مختلفة (فضلت قيمة الشخص ده، ودي اللي كانت عنده):');
    for (const c of kept) lines.push(isHidden(c.field) ? hiddenLine(c.field) : `- ${label(c.field)}: هنا ${show(c.keeperValue)}، وعنده ${show(c.value)}`);
  }
  if (replaced.length) {
    lines.push('', 'قيم أخدناها منه بدل اللي هنا:');
    for (const c of replaced) lines.push(isHidden(c.field) ? hiddenLine(c.field) : `- ${label(c.field)}: بقت ${show(c.keeperValue)}، وكانت هنا ${show(c.value)}`);
  }
  if (input.notCopied.length) lines.push('', `ما اتنقلش (موجود عنده بس، انقله بإيدك لو محتاجه): ${input.notCopied.map(label).join('، ')}`);
  for (const field of input.clearedSelfLinks) lines.push('', `اتشال «${label(field)}» لأنه كان هيشاور على الشخص نفسه بعد الدمج.`);
  const moved = input.moved.filter((m) => m.count > 0);
  if (moved.length) lines.push('', `اتنقل للشخص ده: ${moved.map((m) => `${m.count} ${m.label}`).join('، ')}`);
  return lines.join('\n');
};

// A run where every cluster failed (an expired token, the API down) must show as failed, not as a quiet log line.
// A run someone stopped ends STOPPED, whatever failed before the stop.
export const failWhenNothingMerged = (summary: MergeSummary) => {
  if (!summary.stopped && summary.merged === 0 && summary.failed.length) throw new Error(`person-merge: every cluster failed: ${JSON.stringify(summary.failed)}`);
};

export type MergeSummary = {
  clusters: number;
  merged: number;
  skipped: { ids: string[]; keys: string[]; reason: 'too-big' | 'settling' | 'unverified' }[];
  failed: { keeperId: string; duplicateIds: string[]; error: string }[];
  unread: string[];
  written: number;
  apiCalls: number;
  // True when the run saw أوقف and merged no more clusters.
  stopped: boolean;
  ms: number;
  swept: number;
};

type Context = {
  api: Api;
  refs: PersonRef[];
  now: Date;
  labels: Map<string, string>;
  kinds: Record<string, FieldKind>;
  counter: { written: number };
  // The updatedAt of each person this run wrote itself, so its own writes never trip a guard.
  ownWrites: Map<string, string>;
  // Person fields of a type this job cannot read: every Note names them, so a value only the duplicate held is
  // never lost without a word when the trash empties.
  unread: string[];
};

// The updatedAt guard of one record: the millisecond it was read at (it may be stored finer).
export const guardOn = (updatedAt: string) => {
  const read = new Date(updatedAt);
  return `and: [{ updatedAt: { gte: "${read.toISOString()}" } }, { updatedAt: { lt: "${new Date(read.getTime() + 1).toISOString()}" } }]`;
};

const refFilter = (ref: PersonRef, ids: readonly string[], excludeSelf: string | null) =>
  `{ ${ref.joinColumn}: { in: ${JSON.stringify(ids)} }${excludeSelf ? `, id: { neq: "${excludeSelf}" }` : ''}, ${WITH_DELETED} }`;

// How many rows of `ref` point at `id` (trashed rows included; a person's own links excluded).
const countRefs = async (api: Api, ref: PersonRef, id: string) =>
  (await api.gql<Record<string, { totalCount: number }>>(`{ ${ref.plural}(filter: ${refFilter(ref, [id], ref.singular === 'person' ? id : null)}) { totalCount } }`))[
    ref.plural
  ].totalCount;

// Moves every row of `ref` that points at `from` to `to`, trashed rows too, 200 per update, until a read finds
// none. A person row that would point at itself (`to` is its own id) is cleared instead, unless SELF_LOOP_ALLOWED;
// the duplicate's own links stay on it. An update that moves nothing while rows remain throws.
const repoint = async (ctx: Context, ref: PersonRef, from: string, to: string) => {
  const isPerson = ref.singular === 'person';
  const mutation = `mutation($ids: [UUID!], $data: ${capitalize(ref.singular)}UpdateInput!) {
    update${capitalize(ref.plural)}(filter: { id: { in: $ids }, ${ref.joinColumn}: { eq: "${from}" } }, data: $data) { id updatedAt } }`;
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
        const result = await ctx.api.gql<Record<string, { id: string; updatedAt: string }[]>>(mutation, { ids: chunk, data: { [ref.joinColumn]: value } });
        const rows = result[`update${capitalize(ref.plural)}`];
        if (isPerson) for (const row of rows) ctx.ownWrites.set(row.id, row.updatedAt);
        moved += rows.length;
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
    if (STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) continue;
    const count = await countRefs(ctx.api, ref, id);
    if (count) left.push(`${ref.plural}.${ref.joinColumn} (${count})`);
  }
  return left;
};

type Full = PersonIn & { raw: Record<string, unknown> };

// The names of the people link fields point at in these conflicts, for the Note.
const linkedNames = async (ctx: Context, conflicts: readonly Conflict[]) => {
  const ids = [
    ...new Set(
      conflicts
        .filter((c) => ctx.kinds[c.field] === 'PERSON_LINK' || ctx.kinds[c.field] === 'PERSON_LINK_SELF')
        .flatMap((c) => [c.keeperValue, c.value])
        .filter((v): v is string => typeof v === 'string'),
    ),
  ];
  const rows = await ctx.api.readWhereIn<{ id: string; name: unknown }>('people', 'id name { firstName lastName }', 'id', ids, WITH_DELETED);
  return new Map(rows.map((r) => [r.id, fullName(r.name) || r.id]));
};

// One cluster, as planned. Returns false when the keeper changed since it was read (the guarded patch wrote
// nothing): the cluster waits for the next run. Throws when a step fails: the run reports it and goes on.
const mergeCluster = async (ctx: Context, plan: MergePlan, people: ReadonlyMap<string, Full>, selfFields: readonly PersonRef[]) => {
  const keeper = people.get(plan.keeperId)!;
  const { api } = ctx;
  const names = await linkedNames(ctx, plan.conflicts);

  // Every Note first, before anything is written: a run killed after the keeper patch would plan again from the
  // patched keeper, where a value the patch replaced (brokerStatus BROKER over the keeper's own) no longer differs.
  for (const duplicateId of plan.duplicateIds) {
    const duplicate = people.get(duplicateId)!;
    const duplicateName = fullName(duplicate.fields.name);
    const conflicts = plan.conflicts.filter((c) => c.fromId === duplicateId);
    // The keeper's own self-links to this duplicate that would point at the keeper itself, unless the patch gave
    // the link another value.
    const clearedSelfLinks = selfFields
      .filter((ref) => !SELF_LOOP_ALLOWED.has(ref.field) && keeper.raw[ref.joinColumn] === duplicateId && !(ref.joinColumn in plan.patch))
      .map((ref) => ref.field);

    // Counted before anything moves: a rerun after a partial move finds the Note already written.
    const moved: { label: string; count: number }[] = [];
    const recovery: string[] = [];
    for (const ref of ctx.refs) {
      const links = await api.readAll<{ id: string }>(ref.plural, 'id', refFilter(ref, [duplicateId], ref.singular === 'person' ? duplicateId : null));
      moved.push({ label: ref.label, count: links.length });
      if (links.length) recovery.push([ref.plural + '.' + ref.joinColumn, ...links.map((row) => row.id)].join(' '));
    }

    const notCopied = [...plan.notCopied.filter((n) => n.fromId === duplicateId).map((n) => n.field), ...ctx.unread];
    const details = noteMarkdown({ duplicateName, keys: plan.keys, conflicts, notCopied, labels: ctx.labels, names, hidden: HIDDEN_PERSON_FIELDS, clearedSelfLinks, moved });
    const markdown = [details, '', 'روابط الملف القديم قبل الدمج للاسترجاع:', duplicateId, ...recovery].join('\n');
    // The id holds what the Note records (not the moved counts, which shrink on a rerun after a partial move): a
    // rerun of the same plan finds its Note written, and a plan that changed (the keeper was edited and its patch
    // missed the guard) writes its own Note instead of being skipped as done.
    const recorded = JSON.stringify({ duplicateName, keys: plan.keys, conflicts, notCopied, clearedSelfLinks });
    const noteId = uid(`merge.note.${keeper.id}.${duplicateId}.${recorded}`);
    const note = { id: noteId, title: `اتدمج: ${duplicateName || 'شخص من غير اسم'}`, bodyV2: { markdown } };
    const noteTarget = { id: uid(`merge.noteTarget.${noteId}`), noteId, targetPersonId: keeper.id };
    ctx.counter.written += await createOnce(api, 'Note', 'Notes', [note]);
    ctx.counter.written += await createOnce(api, 'NoteTarget', 'NoteTargets', [noteTarget]);
  }

  let copiedBuyerStageAt: string | undefined;
  if (Object.keys(plan.patch).length) {
    const result = await api.gql<{ updatePeople: { id: string; updatedAt: string }[] }>(
      `mutation($ids: [UUID!], $data: PersonUpdateInput!) { updatePeople(filter: { id: { in: $ids }, ${guardOn(ctx.ownWrites.get(keeper.id) ?? keeper.updatedAt)} }, data: $data) { id updatedAt } }`,
      { ids: [keeper.id], data: plan.patch },
    );
    if (!result.updatePeople.length) return false;
    if ('buyerStage' in plan.patch) copiedBuyerStageAt = result.updatePeople[0].updatedAt;
    ctx.ownWrites.set(keeper.id, result.updatePeople[0].updatedAt);
    ctx.counter.written += result.updatePeople.length;
  }
  const keeperName = fullName(plan.patch.name ?? keeper.fields.name);

  for (const duplicateId of plan.duplicateIds) {
    const duplicate = people.get(duplicateId)!;
    const duplicateName = fullName(duplicate.fields.name);
    const conflicts = plan.conflicts.filter((c) => c.fromId === duplicateId);

    for (const ref of ctx.refs) {
      if (STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) continue;
      await repoint(ctx, ref, duplicateId, keeper.id);
    }
    const left = await leftovers(ctx, duplicateId);
    if (left.length) throw new Error(`person ${duplicateId} is still referenced after the merge into ${keeper.id}: ${left.join(', ')}`);

    // Before the trash, and a failed write stops the cluster: the next run finds the duplicate live and writes the
    // event again under the same id.
    const { failed } = await emitFromJob(api, personMerged({
      keeperId: keeper.id, keeperName, duplicateId, duplicateName, conflicts, copiedBuyerStageAt, at: ctx.now,
    }));
    if (failed) throw new Error(`could not write the merge event of ${duplicateId}`);

    // Guarded like the keeper: a duplicate someone edited since it was read (other than by this run's own moves) is
    // left live for the next run, which plans again from what it holds now.
    const readAt = ctx.ownWrites.get(duplicateId) ?? duplicate.updatedAt;
    const marked = await api.gql<{ updatePeople: { id: string; updatedAt: string }[] }>(
      `mutation($ids: [UUID!], $data: PersonUpdateInput!) { updatePeople(filter: { id: { in: $ids }, ${guardOn(readAt)} }, data: $data) { id updatedAt } }`,
      { ids: [duplicateId], data: { mergedIntoId: keeper.id } },
    );
    if (!marked.updatePeople.length) throw new Error(`person ${duplicateId} changed while it was merged; the next run retries`);
    const trashed = await api.gql<{ deletePeople: { id: string }[] }>(
      `mutation($ids: [UUID!]) { deletePeople(filter: { id: { in: $ids }, ${guardOn(marked.updatePeople[0].updatedAt)} }) { id } }`,
      { ids: [duplicateId] },
    );
    // Twenty answers a guarded soft delete with no rows even when it trashed the row: the trash moves updatedAt, so
    // its re-read no longer matches the guard (seen live, #64). Only a re-read tells a trash from a refusal.
    if (!trashed.deletePeople.length) {
      const [row] = await api.readWhereIn<{ id: string; deletedAt: string | null }>('people', 'id deletedAt', 'id', [duplicateId], WITH_DELETED);
      if (!row?.deletedAt) throw new Error(`person ${duplicateId} changed before its trash; the next run retries`);
    }
    ctx.counter.written += 2;
  }
  return true;
};

// The live people sharing a phone with anyone changed since `since`: candidates by the last 4 digits (so a number
// stored formatted or in Arabic digits is found), checked by key, following each found person's other phones until
// no new key turns up or `cap` people.
const recentCandidates = async (api: Api, since: Date, cap: number): Promise<Light[]> => {
  const found = new Map<string, Light>();
  for (const p of await api.readAll<Light>('people', LIGHT, `{ updatedAt: { gte: "${since.toISOString()}" } }`)) found.set(p.id, p);
  const searched = new Set<string>();
  for (;;) {
    const keys = [...new Set([...found.values()].flatMap((p) => phoneKeys(p.phones)))].filter((k) => !searched.has(k));
    if (!keys.length || found.size > cap) break;
    for (const batch of chunks(keys, 5)) {
      batch.forEach((k) => searched.add(k));
      const or = batch.flatMap(keySuffixes).flatMap((digits) => [
        `{ phones: { primaryPhoneNumber: { like: ${JSON.stringify(`%${digits}`)} } } }`,
        `{ phones: { additionalPhones: { like: ${JSON.stringify(`%${digits}%`)} } } }`,
      ]);
      for (const p of await api.readAll<Light>('people', LIGHT, `{ or: [${or.join(', ')}] }`)) {
        if (phoneKeys(p.phones).some((k) => batch.includes(k))) found.set(p.id, p);
      }
    }
  }
  return [...found.values()];
};

// Trashed people already merged whose references came back (a row attached to them after the merge): moved to
// the person they were merged into, following a chain to its live end. One that fails is reported.
const sweep = async (ctx: Context, failed: MergeSummary['failed']) => {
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
      const rows = await ctx.api.readAll<Record<string, string>>(ref.plural, `id ${ref.joinColumn}`, refFilter(ref, chunk, null));
      // As in a merge, every row moves but a person's link to itself (repoint leaves those).
      for (const row of rows) if (!(ref.singular === 'person' && row.id === row[ref.joinColumn])) referenced.add(row[ref.joinColumn]);
    }
  }
  const before = ctx.counter.written;
  for (const id of [...referenced].sort()) {
    try {
      for (const ref of ctx.refs) if (!STAYS_ON_DUPLICATE.has(`${ref.plural}.${ref.joinColumn}`)) await repoint(ctx, ref, id, finalOf(id));
    } catch (error) {
      failed.push({ keeperId: finalOf(id), duplicateIds: [id], error: error instanceof Error ? error.message : String(error) });
    }
  }
  return ctx.counter.written - before;
};

// `since` null: every live person (nightly). Otherwise people changed since then and whoever shares a phone with
// them. At most `maxClusters` merges per run, and none started after `budgetMs` or once someone pressed أوقف on
// شغال دلوقتي (a cluster in flight finishes; its steps repeat safely anyway).
export const runPersonMerge = async (
  api: Api,
  { now, since, maxClusters, budgetMs }: { now: Date; since: Date | null; maxClusters: number; budgetMs: number },
  run: Run = NO_RUN,
  verified: readonly { keeperId: string; duplicateId: string; keeperVersion: string; duplicateVersion: string }[] = [],
): Promise<MergeSummary> => {
  const started = Date.now();
  run.step('بدور على الأرقام المكررة');
  const objects = (await api.metadata<{ objects: { edges: { node: MetaObject }[] } }>(META_QUERY)).objects.edges.map((e) => e.node);
  const refs = discoverPersonRefs(objects);
  const { fields, unread } = personFields(objects);
  const selfFields = refs.filter((r) => r.singular === 'person');
  const kinds = Object.fromEntries(fields.flatMap((f) => (f.kind ? [[f.name, f.kind] as const] : [])));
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
    kinds,
    counter: { written: 0 },
    ownWrites: new Map(),
    unread,
  };

  const manual = verified.length === 1;
  const light = manual
    ? await api.readWhereIn<Light>('people', LIGHT, 'id', [verified[0].keeperId, verified[0].duplicateId])
    : since === null ? await api.readAll<Light>('people', LIGHT) : await recentCandidates(api, since, maxClusters * (MAX_CLUSTER + 1));
  const groups = clusters(light);
  const ids = groups.flatMap((c) => c.members.map((m) => m.id));
  const approvedIds = new Set(verified.flatMap((pair) => [pair.keeperId, pair.duplicateId]));
  const selection = ['id createdAt updatedAt', PHONES, 'emails { primaryEmail additionalEmails }', ...fields.map((f) => f.select), ...selfFields.map((r) => r.joinColumn)];
  const rows = await api.readWhereIn<Record<string, unknown>>('people', [...new Set(selection)].join(' '), 'id', ids.filter((id) => approvedIds.has(id)));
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

  const { plans, skipped } = planMerges([...people.values()].sort(byAge), { skip: COMPUTED_BY_JOBS, kinds });
  const summarySkipped: MergeSummary['skipped'] = [...skipped];
  for (const { members, keys } of groups) {
    if (!members.some(({ id }) => approvedIds.has(id))) {
      summarySkipped.push({ ids: members.map(({ id }) => id), keys, reason: 'unverified' });
    }
  }
  const failed: MergeSummary['failed'] = [];
  const settledBefore = now.getTime() - SETTLE_MINUTES * 60_000;
  let merged = 0;
  let done = 0;
  let stopped = false;
  for (const [index, plan] of plans.entries()) {
    if (done >= maxClusters || Date.now() - started > budgetMs) break;
    stopped = run.stopRequested;
    if (stopped) break;
    run.step(`بدمج ${index + 1} من ${plans.length}`, (index / plans.length) * 100);
    const members = [plan.keeperId, ...plan.duplicateIds];
    const approved = plan.duplicateIds.length === 1 && verified.some((pair) =>
      pair.keeperId === plan.keeperId && pair.duplicateId === plan.duplicateIds[0] &&
      pair.keeperVersion === people.get(pair.keeperId)?.updatedAt && pair.duplicateVersion === people.get(pair.duplicateId)?.updatedAt);
    if (!approved) {
      summarySkipped.push({ ids: members, keys: plan.keys, reason: 'unverified' });
      continue;
    }
    if (!manual && members.some((id) => Date.parse(people.get(id)!.updatedAt) > settledBefore)) {
      summarySkipped.push({ ids: members, keys: plan.keys, reason: 'settling' });
      continue;
    }
    done++;
    try {
      if (await mergeCluster(ctx, plan, people, selfFields)) merged += plan.duplicateIds.length;
    } catch (error) {
      failed.push({ keeperId: plan.keeperId, duplicateIds: plan.duplicateIds, error: error instanceof Error ? error.message : String(error) });
    }
  }
  stopped ||= run.stopRequested;
  const swept = manual || Date.now() - started > budgetMs || stopped ? 0 : await sweep(ctx, failed);

  return {
    clusters: groups.length,
    merged,
    skipped: summarySkipped,
    failed,
    unread,
    written: ctx.counter.written,
    apiCalls: api.calls(),
    ms: Date.now() - started,
    swept,
    stopped,
  };
};
