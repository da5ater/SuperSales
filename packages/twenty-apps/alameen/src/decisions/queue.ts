import { isReminder, receipt } from 'src/decisions/reminders';
import { type DecisionItem, type DecisionSpec, type ModuleContract } from 'src/command-center/contract';
import { byRank, score, TOP } from 'src/decisions/rank';

// A person's answer to an item: skip it until it changes, or snooze it until a time. One per item key.
export type Mark = { updatedAt?: string; name: string; action: 'SKIPPED' | 'SNOOZED'; until: string | null; version: string | null };

export type QueueEntry = DecisionItem & {
  key: string;
  module: string;
  moduleLabel: string;
  type: string;
  label: string;
  approveLabel: string | null;
  score: number;
};

export type Queue = { items: QueueEntry[]; total: number; history?: { key: string; line: string; note: string; at: string; until: string | null }[] };

export const decisionKey = (module: Pick<ModuleContract, 'id'>, type: string, recordId: string) => `${module.id}.${type}.${recordId}`;

// What a module's source returned for one type, before ranking.
export type Source = { module: Pick<ModuleContract, 'id' | 'label'>; type: string; spec: DecisionSpec; items: readonly DecisionItem[] };

// A snooze hides until its time; a skip hides while the item is the version the person skipped.
export const isHidden = (entry: Pick<QueueEntry, 'key' | 'version' | 'latestExchangeAt'>, mark: Mark | undefined, now: Date) => {
  if (!mark) return false;
  if (isReminder(entry.key)) {
    const log = receipt(mark.version);
    if (log) {
      if (log.pending || log.source !== entry.version) return false;
    } else {
      if (mark.version !== entry.version.split('|')[0]) return false;
      if (entry.latestExchangeAt && mark.updatedAt && Date.parse(entry.latestExchangeAt) > Date.parse(mark.updatedAt)) return false;
    }
    if (mark.action === 'SKIPPED') return true;
  }
  if (mark.action === 'SNOOZED') return mark.until !== null && new Date(mark.until).getTime() > now.getTime();
  // Twenty stores an empty text as null, so the two read alike.
  return (mark.version ?? '') === entry.version;
};

// Every module's open items in one list: hidden ones dropped, the rest ranked, the top TOP returned with the
// total that is waiting.
export const buildQueue = (sources: readonly Source[], marks: readonly Mark[], now: Date, limit = TOP): Queue => {
  const markOf = new Map(marks.map((mark) => [mark.name, mark]));
  const entries = sources.flatMap(({ module, type, spec, items }) =>
    items.map((item): QueueEntry => ({
      ...item,
      key: decisionKey(module, type, item.recordId),
      module: module.id,
      moduleLabel: module.label,
      type,
      label: spec.label,
      approveLabel: spec.approve?.label ?? null,
      score: score(item, spec, now),
    })),
  );
  const unique = new Map(entries.map((entry) => [entry.key, entry]));
  const visible = [...unique.values()].filter((entry) => !isHidden(entry, markOf.get(entry.key), now)).sort(byRank);
  const history = marks.flatMap((mark) => {
    const entry = unique.get(mark.name);
    const log = receipt(mark.version);
    if (!entry || !isReminder(entry.key) || !log) return [];
    const changed = log.source !== entry.version;
    return [{ key: entry.key, line: entry.line, note: log.note + (changed ? ' · البيانات اتغيرت' : ''), at: log.at, until: changed ? null : mark.until }];
  });
  return { items: visible.slice(0, limit), total: visible.length, ...(history.length ? { history } : {}) };
};

// Finds the module and type a key belongs to: ids and types contain dots, so the key is matched against the
// registry rather than split.
export const parseKey = (modules: readonly ModuleContract[], key: string) => {
  for (const module of modules) {
    for (const [type, spec] of Object.entries(module.decisions)) {
      const prefix = `${module.id}.${type}.`;
      if (key.startsWith(prefix) && key.length > prefix.length) return { module, type, spec, recordId: key.slice(prefix.length) };
    }
  }
  return null;
};
