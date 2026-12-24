import { type Api, type DecisionSpec, type ModuleContract } from 'src/command-center/contract';
import { mayApprove, maySeeItem, maySeeType } from 'src/decisions/gate';
import { type Mark, parseKey, type Queue, buildQueue, type Source } from 'src/decisions/queue';
import { DECISION_MARK, uid } from 'src/ids';
import { isPermissionDenied } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';

// The decisions queue's I/O: read every module's items and the marks on them, and write an answer. The rules
// (merge, hide, rank) are pure, in queue.ts and rank.ts.

const MARK_FIELDS = 'id name action until version';
const DUPLICATE = 'A duplicate entry was detected';

// The read runs with the caller's role: a type whose declared access missed something the role can't read is
// left out for that caller rather than failing the whole queue.
const readVisible = async (api: Api, spec: DecisionSpec, now: Date) => {
  try {
    return await spec.read(api, now);
  } catch (error) {
    if (isPermissionDenied(error)) return [];
    throw error;
  }
};

// Only what `viewer` may see (src/decisions/gate.ts): a type they cannot read is never read at all.
export const readQueueInputs = async (api: Api, modules: readonly ModuleContract[], viewer: ViewerAccess, now: Date) => {
  const sources: Source[] = await Promise.all(
    modules.flatMap((module) =>
      Object.entries(module.decisions)
        .filter(([, spec]) => maySeeType(viewer, spec))
        .map(async ([type, spec]) => ({
          module,
          type,
          spec,
          items: (await readVisible(api, spec, now)).filter((item) => maySeeItem(viewer, spec, item)),
        })),
    ),
  );
  const keys = sources.flatMap(({ module, type, items }) => items.map((item) => `${module.id}.${type}.${item.recordId}`));
  // Marks of items that are no longer open are left alone: they cost nothing and a returning item meets its own.
  const marks = await api.readWhereIn<Mark>('decisionMarks', MARK_FIELDS, 'name', keys);
  return { sources, marks };
};

export const readQueue = async (api: Api, modules: readonly ModuleContract[], viewer: ViewerAccess, now: Date, limit?: number): Promise<Queue> => {
  const { sources, marks } = await readQueueInputs(api, modules, viewer, now);
  const queue = buildQueue(sources, marks, now, limit);
  // The approve button only for who may press it: the route would refuse anyone else anyway.
  const specOf = new Map(sources.map(({ module, type, spec }) => [`${module.id}.${type}`, spec]));
  const items = queue.items.map((entry) => {
    const spec = specOf.get(`${entry.module}.${entry.type}`);
    return spec && mayApprove(viewer, spec, entry) ? entry : { ...entry, approveLabel: null };
  });
  return { ...queue, items };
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

const UNKNOWN_KEY: Outcome = { ok: false, reason: 'القرار ده مش معروف' };

// Answers one item: re-reads it first, so a key that no longer names an open item (settled by someone else, or
// never there) answers ok:false rather than failing. An item `viewer` may not see answers as an unknown key, so
// the answer says nothing of what is behind it; approve also needs update on what it writes.
export const act = async (api: Api, modules: readonly ModuleContract[], viewer: ViewerAccess, key: string, answer: Answer, now: Date): Promise<Outcome> => {
  const found = parseKey(modules, key);
  if (!found || !maySeeType(viewer, found.spec)) return UNKNOWN_KEY;
  const item = (await readVisible(api, found.spec, now)).find((candidate) => candidate.recordId === found.recordId);
  if (item && !maySeeItem(viewer, found.spec, item)) return UNKNOWN_KEY;
  if (!item) return { ok: false, reason: 'القرار ده اتحل قبل كده' };
  if (item.version !== answer.version) return { ok: false, reason: 'القرار اتغير، اتحدث' };

  if (answer.action === 'approve') {
    if (!found.spec.approve) return { ok: false, reason: 'القرار ده مفيهوش موافقة' };
    if (!mayApprove(viewer, found.spec, item)) return { ok: false, reason: 'مش مسموحلك توافق على القرار ده' };
    const approved = await found.spec.approve.run(api, found.recordId, now, item);
    if (typeof approved === 'string') return { ok: false, reason: approved };
    return approved ? { ok: true } : { ok: false, reason: 'القرار ده اتحل قبل كده' };
  }
  // A skip or snooze is one mark for everyone, so only a seat that may edit the marks hides an item from the rest;
  // and an item whose approve writes a field locked for some (#114: only Mohamed approves a visit photo) is his to
  // put off too, or a seat could hide it from him.
  const mayPutOff = viewer.canUpdate(DECISION_MARK.object) && (!found.spec.approve?.fields?.length || mayApprove(viewer, found.spec, item));
  if (!mayPutOff) return { ok: false, reason: 'مش مسموحلك تأجل أو تتخطى القرار ده' };
  if (answer.action === 'skip') {
    return (await writeMark(api, key, { action: 'SKIPPED', until: null, version: item.version })) ? { ok: true } : NOT_SAVED;
  }
  const until = new Date(answer.until);
  if (Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return { ok: false, reason: 'ميعاد التأجيل لازم يكون جاي' };
  return (await writeMark(api, key, { action: 'SNOOZED', until: until.toISOString(), version: item.version })) ? { ok: true } : NOT_SAVED;
};
