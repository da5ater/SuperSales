import { type DecisionItem, type DecisionSpec, type ModuleContract } from 'src/command-center/contract';
import { byRank, score, TOP } from 'src/decisions/rank';

// A person's answer to an item: skip it until it changes, or snooze it until a time. One per item key.
export type Mark = { name: string; action: 'SKIPPED' | 'SNOOZED'; until: string | null; version: string | null };

export type QueueEntry = DecisionItem & {
  key: string;
  module: string;
  moduleLabel: string;
  type: string;
  label: string;
  approveLabel: string | null;
  score: number;
};

export type Queue = { items: QueueEntry[]; total: number };

export const decisionKey = (module: Pick<ModuleContract, 'id'>, type: string, recordId: string) => `${module.id}.${type}.${recordId}`;

// What a module's source returned for one type, before ranking.
export type Source = { module: Pick<ModuleContract, 'id' | 'label'>; type: string; spec: DecisionSpec; items: readonly DecisionItem[] };

// A snooze hides until its time; a skip hides while the item is the version the person skipped.
export const isHidden = (entry: Pick<QueueEntry, 'key' | 'version'>, mark: Mark | undefined, now: Date) => {
  if (!mark) return false;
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
  const visible = entries.filter((entry) => !isHidden(entry, markOf.get(entry.key), now)).sort(byRank);
  return { items: visible.slice(0, limit), total: visible.length };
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
