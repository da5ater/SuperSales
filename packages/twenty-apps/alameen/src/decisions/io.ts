import { type Api, type ModuleContract } from 'src/command-center/contract';
import { type Mark, parseKey, type Queue, buildQueue, type Source } from 'src/decisions/queue';
import { uid } from 'src/ids';

// The decisions queue's I/O: read every module's items and the marks on them, and write an answer. The rules
// (merge, hide, rank) are pure, in queue.ts and rank.ts.

const MARK_FIELDS = 'id name action until version';
const DUPLICATE = 'A duplicate entry was detected';

export const readQueue = async (api: Api, modules: readonly ModuleContract[], now: Date, limit?: number): Promise<Queue> => {
  const sources: Source[] = (
    await Promise.all(
      modules.flatMap((module) =>
        Object.entries(module.decisions).map(async ([type, spec]) => ({ module, type, spec, items: await spec.read(api, now) })),
      ),
    )
  );
  const keys = sources.flatMap(({ module, type, items }) => items.map((item) => `${module.id}.${type}.${item.recordId}`));
  // Marks of items that are no longer open are left alone: they cost nothing and a returning item meets its own.
  const marks = await api.readWhereIn<Mark>('decisionMarks', MARK_FIELDS, 'name', keys);
  return buildQueue(sources, marks, now, limit);
};

// `version` is the one the person saw on the row: an answer to an item that has changed since is refused.
export type Answer = { version: string } & ({ action: 'approve' } | { action: 'skip' } | { action: 'snooze'; until: string });

export type Outcome = { ok: true } | { ok: false; reason: string };

// One row per key: the id comes from the key, so a second answer updates the first. A create that meets the
// row (an earlier answer) restores it from the trash, in case the person deleted it to unskip, and updates it.
// False when the update still touched no row.
const writeMark = async (api: Api, key: string, mark: Pick<Mark, 'action' | 'until' | 'version'>): Promise<boolean> => {
  const id = uid(`decisionMark.${key}`);
  try {
    await api.createMany('DecisionMark', 'DecisionMarks', [{ id, name: key, ...mark }]);
    return true;
  } catch (error) {
    if (!String(error).includes(DUPLICATE)) throw error;
    await api.gql('mutation($id: UUID!) { restoreDecisionMarks(filter: { id: { eq: $id } }) { id } }', { id });
    return (await api.updateByValueIds('DecisionMark', 'DecisionMarks', [{ id, value: mark }], (value) => value)).length > 0;
  }
};

const NOT_SAVED: Outcome = { ok: false, reason: 'مقدرتش أحفظ الإجابة، جرّب تاني' };

// Answers one item: re-reads it first, so a key that no longer names an open item (settled by someone else, or
// never there) answers ok:false rather than failing.
export const act = async (api: Api, modules: readonly ModuleContract[], key: string, answer: Answer, now: Date): Promise<Outcome> => {
  const found = parseKey(modules, key);
  if (!found) return { ok: false, reason: 'القرار ده مش معروف' };
  const item = (await found.spec.read(api, now)).find((candidate) => candidate.recordId === found.recordId);
  if (!item) return { ok: false, reason: 'القرار ده اتحل قبل كده' };
  if (item.version !== answer.version) return { ok: false, reason: 'القرار اتغير، اتحدث' };

  if (answer.action === 'approve') {
    if (!found.spec.approve) return { ok: false, reason: 'القرار ده مفيهوش موافقة' };
    const approved = await found.spec.approve.run(api, found.recordId, now);
    if (typeof approved === 'string') return { ok: false, reason: approved };
    return approved ? { ok: true } : { ok: false, reason: 'القرار ده اتحل قبل كده' };
  }
  if (answer.action === 'skip') {
    return (await writeMark(api, key, { action: 'SKIPPED', until: null, version: item.version })) ? { ok: true } : NOT_SAVED;
  }
  const until = new Date(answer.until);
  if (Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return { ok: false, reason: 'ميعاد التأجيل لازم يكون جاي' };
  return (await writeMark(api, key, { action: 'SNOOZED', until: until.toISOString(), version: item.version })) ? { ok: true } : NOT_SAVED;
};
