// One person per phone (#64), the pure part: which live people are the same person (they share a phone key), who
// of them stays (the keeper), and what the keeper takes from the others. The I/O is src/jobs/person-merge-run.ts.
//
// Nothing a duplicate holds is dropped: a value the keeper lacks is copied onto the keeper, a list is unioned, and
// a value that differs from the keeper's is a Conflict, which the run writes into a Note on the keeper and into the
// merge event. The duplicate itself only goes to the trash, with every value it had.
import { phoneEntries, phoneKeys, type Phones } from 'src/jobs/phone';

export type Emails = { primaryEmail: string | null; additionalEmails: string[] | null } | null;

export type PersonIn = {
  id: string;
  createdAt: string;
  updatedAt: string;
  phones: Phones;
  emails: Emails;
  // Every other field the merge reads, by name, as Twenty returns it.
  fields: Record<string, unknown>;
};

export type Conflict = { field: string; keeperValue: unknown; fromId: string; value: unknown };

export type MergePlan = {
  keeperId: string;
  // Oldest first.
  duplicateIds: string[];
  keys: string[];
  // Only what changes on the keeper.
  patch: Record<string, unknown>;
  conflicts: Conflict[];
};

export type Skipped = { ids: string[]; keys: string[]; reason: 'too-big' };

// More people than this on one phone is a shared office or family number, not one person typed twice: such a
// cluster is reported and never merged.
export const MAX_CLUSTER = 5;

// Oldest first; equal createdAt by smallest id. Order-independent, and a newer person joining a cluster never
// changes its keeper.
export const byAge = (a: Pick<PersonIn, 'id' | 'createdAt'>, b: Pick<PersonIn, 'id' | 'createdAt'>) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCurrency = (value: Obj) => 'amountMicros' in value;
const isRichText = (value: Obj) => 'markdown' in value || 'blocknote' in value;
const isLinks = (value: Obj) => 'primaryLinkUrl' in value;

// '' / null / [] are all "empty"; a composite is empty when every part is (a money amount when it has no amount,
// a rich text when it has no text).
export const isEmpty = (value: unknown): boolean => {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (isObject(value)) {
    if (isCurrency(value)) return value.amountMicros === null || value.amountMicros === undefined || value.amountMicros === '';
    if (isRichText(value)) return isEmpty(value.markdown);
    return Object.values(value).every(isEmpty);
  }
  return false;
};

// The form two values are compared in: empties as null, a money amount as a number, a rich text by its text.
const canonical = (value: unknown): unknown => {
  if (isEmpty(value)) return null;
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(canonical);
  if (isObject(value)) {
    if (isCurrency(value)) return { amountMicros: Number(value.amountMicros), currencyCode: value.currencyCode ?? null };
    if (isRichText(value)) return { markdown: canonical(value.markdown) };
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
};
export const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

const unionBy = <T>(items: readonly T[], keyOf: (item: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

type Link = { url: string; label: string | null };
const linksOf = (value: unknown): Link[] => {
  if (!isObject(value)) return [];
  const primary = typeof value.primaryLinkUrl === 'string' && value.primaryLinkUrl.trim()
    ? [{ url: value.primaryLinkUrl, label: (value.primaryLinkLabel as string | null) ?? null }]
    : [];
  const secondary = Array.isArray(value.secondaryLinks) ? (value.secondaryLinks as Link[]).filter((l) => l?.url?.trim()) : [];
  return [...primary, ...secondary.map((l) => ({ url: l.url, label: l.label ?? null }))];
};
const linkKey = (link: Link) => link.url.trim().toLowerCase().replace(/\/+$/, '');

// One field's merged value: a list is unioned, links too (the keeper's primary stays first), and a single value
// is the keeper's, filled from the oldest duplicate when the keeper's is empty. Every other value that differs is
// a conflict.
const mergeField = (field: string, keeper: unknown, duplicates: readonly { id: string; value: unknown }[]) => {
  const conflicts: Conflict[] = [];
  const all = [keeper, ...duplicates.map((d) => d.value)];

  if (all.some(Array.isArray)) {
    const items = all.flatMap((v) => (Array.isArray(v) ? v : isEmpty(v) ? [] : [v]));
    return { value: unionBy(items, (item) => JSON.stringify(canonical(item))), conflicts };
  }
  if (all.some((v) => isObject(v) && isLinks(v))) {
    const links = unionBy(all.flatMap(linksOf), linkKey);
    const [primary, ...secondary] = links;
    return {
      value: primary
        ? { primaryLinkUrl: primary.url, primaryLinkLabel: primary.label ?? '', secondaryLinks: secondary }
        : keeper,
      conflicts,
    };
  }

  let value = keeper;
  for (const duplicate of duplicates) {
    if (isEmpty(duplicate.value) || same(value, duplicate.value)) continue;
    if (isEmpty(value)) value = duplicate.value;
    else conflicts.push({ field, keeperValue: value, fromId: duplicate.id, value: duplicate.value });
  }
  return { value, conflicts };
};

// The keeper's phones with every other phone of the cluster added once by key (a phone with no key once by its
// digits). The keeper's primary stays; a keeper with none takes the oldest duplicate's.
const mergePhones = (keeper: Phones, duplicates: readonly Phones[]) => {
  const entries = unionBy([keeper, ...duplicates].flatMap(phoneEntries), (p) => p.key ?? `digits:${p.number.replace(/\D/g, '')}`);
  const strip = ({ number, countryCode, callingCode }: (typeof entries)[number]) => ({ number, countryCode, callingCode });
  if (keeper?.primaryPhoneNumber || !entries.length) {
    return {
      primaryPhoneNumber: keeper?.primaryPhoneNumber ?? '',
      primaryPhoneCountryCode: keeper?.primaryPhoneCountryCode ?? '',
      primaryPhoneCallingCode: keeper?.primaryPhoneCallingCode ?? '',
      // entries[0] is the keeper's primary.
      additionalPhones: entries.slice(keeper?.primaryPhoneNumber ? 1 : 0).map(strip),
    };
  }
  const [primary, ...rest] = entries;
  return {
    primaryPhoneNumber: primary.number,
    primaryPhoneCountryCode: primary.countryCode ?? '',
    primaryPhoneCallingCode: primary.callingCode ?? '',
    additionalPhones: rest.map(strip),
  };
};
const phonesChanged = (before: Phones, after: ReturnType<typeof mergePhones>) =>
  (before?.primaryPhoneNumber ?? '') !== after.primaryPhoneNumber ||
  JSON.stringify((before?.additionalPhones ?? []).map((p) => p.number)) !== JSON.stringify(after.additionalPhones.map((p) => p.number));

// Emails union case-insensitively into additionalEmails only. primaryEmail is unique in Twenty and the duplicate
// still holds its own until it is trashed, so the keeper's primary is never filled or moved; a keeper with no
// primary keeps every address in additionalEmails.
const mergeEmails = (keeper: Emails, duplicates: readonly Emails[]) => {
  const primary = keeper?.primaryEmail?.trim() ? keeper.primaryEmail : null;
  const others = [keeper, ...duplicates]
    .flatMap((e) => [...(e === keeper ? [] : [e?.primaryEmail]), ...(e?.additionalEmails ?? [])])
    .filter((email): email is string => !!email?.trim());
  const additional = unionBy(others, (email) => email.trim().toLowerCase()).filter(
    (email) => email.trim().toLowerCase() !== primary?.trim().toLowerCase(),
  );
  return { primaryEmail: keeper?.primaryEmail ?? '', additionalEmails: additional };
};

// Groups people who share a phone key, transitively (A~B on one phone, B~C on another: one cluster).
export const clusters = <P extends Pick<PersonIn, 'id' | 'phones'>>(people: readonly P[]): { members: P[]; keys: string[] }[] => {
  const parent = new Map<string, string>(people.map((p) => [p.id, p.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const ownerOfKey = new Map<string, string>();
  for (const person of people) {
    for (const key of phoneKeys(person.phones)) {
      const other = ownerOfKey.get(key);
      if (other === undefined) ownerOfKey.set(key, person.id);
      else {
        const [a, b] = [find(other), find(person.id)].sort();
        if (a !== b) parent.set(b, a);
      }
    }
  }
  const groups = new Map<string, P[]>();
  for (const person of people) groups.set(find(person.id), [...(groups.get(find(person.id)) ?? []), person]);
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .map((members) => ({ members, keys: [...new Set(members.flatMap((m) => phoneKeys(m.phones)))].sort() }));
};

// The merge of every cluster of live people sharing a phone. `jobFields` are fields the app's jobs compute
// (module `writes`): they are neither copied nor reported, the jobs recompute them for the keeper.
export const planMerges = (
  people: readonly PersonIn[],
  { maxCluster = MAX_CLUSTER, jobFields = new Set<string>() }: { maxCluster?: number; jobFields?: ReadonlySet<string> } = {},
): { plans: MergePlan[]; skipped: Skipped[] } => {
  const plans: MergePlan[] = [];
  const skipped: Skipped[] = [];

  for (const { members, keys } of clusters([...people].sort(byAge))) {
    const [keeper, ...duplicates] = [...members].sort(byAge);
    if (members.length > maxCluster) {
      skipped.push({ ids: [keeper, ...duplicates].map((p) => p.id), keys, reason: 'too-big' });
      continue;
    }
    const patch: Record<string, unknown> = {};
    const conflicts: Conflict[] = [];

    const names = [...new Set([keeper, ...duplicates].flatMap((p) => Object.keys(p.fields)))].filter((f) => !jobFields.has(f)).sort();
    for (const field of names) {
      const merged = mergeField(
        field,
        keeper.fields[field] ?? null,
        duplicates.map((d) => ({ id: d.id, value: d.fields[field] ?? null })),
      );
      conflicts.push(...merged.conflicts);
      if (!same(merged.value, keeper.fields[field] ?? null)) patch[field] = merged.value;
    }

    const phones = mergePhones(keeper.phones, duplicates.map((d) => d.phones));
    if (phonesChanged(keeper.phones, phones)) patch.phones = phones;
    const emails = mergeEmails(keeper.emails, duplicates.map((d) => d.emails));
    if (!same(emails.additionalEmails, keeper.emails?.additionalEmails ?? [])) patch.emails = emails;

    plans.push({ keeperId: keeper.id, duplicateIds: duplicates.map((d) => d.id), keys, patch, conflicts });
  }

  return { plans: plans.sort((a, b) => (a.keeperId < b.keeperId ? -1 : 1)), skipped };
};

// A value as one line of Arabic text for the merge Note: a name, a list, an amount; '' when empty.
export const describeValue = (value: unknown): string => {
  if (isEmpty(value)) return '';
  if (Array.isArray(value)) return value.map(describeValue).filter(Boolean).join('، ');
  if (isObject(value)) {
    if (isCurrency(value)) return `${(Number(value.amountMicros) / 1_000_000).toLocaleString('en-US')} ${value.currencyCode ?? ''}`.trim();
    if (isRichText(value)) return String(value.markdown ?? '').replace(/\s+/g, ' ').trim();
    if (isLinks(value)) return linksOf(value).map((l) => l.url).join('، ');
    return Object.values(value).map(describeValue).filter(Boolean).join(' ');
  }
  return String(value);
};
