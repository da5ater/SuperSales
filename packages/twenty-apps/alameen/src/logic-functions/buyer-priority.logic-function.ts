import { defineLogicFunction } from 'twenty-sdk/define';
import { type RoutePayload } from 'twenty-sdk/logic-function';

import { type Api, type PayloadOf } from 'src/command-center/contract';
import { emit } from 'src/command-center/emit';
import { type crm } from 'src/command-center/modules/crm.module';
import { crmEvent } from 'src/command-center/registry';
import {
  compareBuyers, PRIORITY_WINDOW_MS, type PriorityAnswer, type PriorityCall, type PriorityCommand, type PriorityMark,
  type PriorityPerson, rankBuyers, type Snapshot, type ViewingFact,
} from 'src/decisions/buyer-priority';
import { CALL, LOGIC_FUNCTION, OPS_EVENT, PERSON, PERSON_B64, VIEWING } from 'src/ids';
import { createApi, WITH_DELETED } from 'src/jobs/api';
import { cairoDay } from 'src/jobs/monthly-target';
import { STANDARD } from 'src/make-it-ours/state';
import { userIdOfToken } from 'src/pulse/new-listings';
import { readViewerAccess } from 'src/roles/viewer';

type EventRow<K extends 'person.merged' | 'buyer.snapshot' | 'buyer.priority' | 'viewing.created' | 'viewing.status'> = {
  eventType: `crm.${K}`;
  payload: PayloadOf<typeof crm, K>;
  id: string;
  subjectId: string;
  occurredAt: string;
};
type Row = EventRow<'person.merged'> | EventRow<'buyer.snapshot'> | EventRow<'buyer.priority'> | EventRow<'viewing.created' | 'viewing.status'>;
const eventTypes: Row['eventType'][] = ['crm.person.merged', 'crm.buyer.priority', 'crm.buyer.snapshot', 'crm.viewing.created', 'crm.viewing.status'];

const readHistory = async (api: Api, now: Date) => {
  const events = await api.readWhereIn<Row>('opsEvents', 'id eventType subjectId occurredAt payload', 'eventType', eventTypes);
  const merges = new Map<string, string>();
  const marks: PriorityMark[] = [];
  const facts: ViewingFact[] = [];
  const snapshots: Snapshot[] = [];
  for (const row of events) {
    const { occurredAt: at, subjectId: buyerId, id } = row;
    if (row.payload?.v !== 1 || !buyerId || !(Date.parse(at) <= now.getTime())) continue;
    if (row.eventType === 'crm.person.merged') {
      merges.set(row.payload.duplicateId, buyerId);
    } else if (row.eventType === 'crm.buyer.priority') {
      const { hot, by, reason } = row.payload;
      marks.push({ buyerId, at, by, reason, hot });
    } else if (row.eventType === 'crm.buyer.snapshot') {
      snapshots.push({ id, at, by: row.payload.by, buyers: row.payload.buyers });
    } else {
      const { viewingId, status, startsAt, buyerId: assigned = buyerId } = row.payload;
      const statusChanged = row.eventType === 'crm.viewing.created' || row.payload.statusChanged === true;
      facts.push({ at, buyerId: assigned, viewingId, status, statusChanged, startsAt: startsAt ?? null });
    }
  }
  snapshots.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { marks, facts, snapshots, merges };
};

const unavailable = { ok: false, reason: 'مش مسموحلك تعرض أو تغيّر أولويات المشترين' } as const;
const handler = async ({ body }: RoutePayload<PriorityCommand>): Promise<PriorityAnswer> => {
  if (!body || !['read', 'mark', 'save'].includes(body.action)) return unavailable;
  const api = createApi();
  const viewer = await readViewerAccess(api);
  const fields = OPS_EVENT.field;
  const readable = [
    [STANDARD.person.object, [STANDARD.person.fields.name, PERSON.buyerStage, PERSON.temperature, PERSON_B64.mergedInto]],
    [CALL.object, [CALL.field.calledAt, CALL.field.person, CALL.field.outcome]],
    [VIEWING.object, [VIEWING.field.buyer, VIEWING.field.status, VIEWING.field.startsAt]],
    [OPS_EVENT.object, [fields.subjectId, fields.eventType, fields.occurredAt, fields.payload]],
  ] as const;
  if (!readable.every(([object, ids]) => viewer.canRead(object) && ids.every((id) => viewer.canReadField(object, id)))) return unavailable;
  const canWrite = viewer.canUpdate(OPS_EVENT.object)
    && [fields.name, fields.eventType, fields.subjectId, fields.subjectObject, fields.person, fields.actorId,
      fields.occurredAt, fields.module, fields.version, fields.payload].every((id) => viewer.canUpdateField(OPS_EVENT.object, id));
  if (body.action !== 'read' && !canWrite) return unavailable;

  const now = new Date();
  const at = now.toISOString();
  const cutoff = new Date(now.getTime() - PRIORITY_WINDOW_MS).toISOString();
  const [people, calls, history] = await Promise.all([
    api.readAll<PriorityPerson>('people', 'id name { firstName lastName } buyerStage temperature mergedIntoId deletedAt', `{ ${WITH_DELETED} }`),
    api.readAll<PriorityCall>('calls', 'id personId calledAt outcome updatedAt', `{ calledAt: { gte: "${cutoff}" } }`),
    readHistory(api, now),
  ]);
  const input = { people, calls, marks: history.marks, facts: history.facts, merges: history.merges };
  const { snapshots } = history;
  let buyers = rankBuyers(input, now);
  if (body.action !== 'read') {
    const userId = userIdOfToken(process.env.TWENTY_APP_ACCESS_TOKEN);
    if (!userId) return unavailable;
    const [member] = await api.readWhereIn<{ id: string; name: PriorityPerson['name'] }>('workspaceMembers', 'id name { firstName lastName }', 'userId', [userId]);
    if (!member) return unavailable;
    const by = [member.name?.firstName, member.name?.lastName].join(' ').trim() || member.id;
    const actorId = member.id;
    if (body.action === 'mark') {
      const buyer = buyers.find((b) => b.id === body.buyerId);
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const hot = body.hot;
      if (!buyer || typeof hot !== 'boolean') return unavailable;
      if (!reason || reason.length > 200) return { ok: false, reason: 'اكتب سبب من حرف لـ ٢٠٠ حرف' };
      if (hot !== buyer.manual) {
        const row = crmEvent('buyer.priority', {
          subjectId: buyer.id, refs: { personId: buyer.id }, actorId, occurredAt: now,
          payload: { v: 1, name: 'اختيار اليوم', by, reason, hot },
        });
        await emit(api, [row]);
        input.marks.push({ buyerId: buyer.id, at, by, reason, hot });
        buyers = rankBuyers(input, now);
      }
    } else {
      if (!buyers.length) return { ok: false, reason: 'مفيش مشترين للمقارنة' };
      const ranked = buyers.map((buyer) => ({ ...buyer, history: buyer.history.slice(0, 1) }));
      const row = crmEvent('buyer.snapshot', {
        subjectId: buyers[0].id, actorId, occurredAt: now,
        payload: { v: 1, name: 'مقارنة المشترين', by, buyers: ranked },
      });
      await emit(api, [row]);
      snapshots.unshift({ id: row.id, at, by, buyers: ranked });
    }
  }
  const snapshot = body.action === 'read' && body.snapshotId ? snapshots.find((s) => s.id === body.snapshotId) : snapshots[0];
  return {
    ok: true, now: at, expiresAt: cairoDay(now).end, canWrite, buyers,
    snapshots: snapshots.map(({ id, at, by }) => ({ id, at, by })),
    comparison: snapshot ? compareBuyers(snapshot, input, now) : null,
  };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.buyerPriority,
  name: 'buyer-priority',
  description: 'Separate daily buyer choices from dated signals and compare frozen cohorts with recorded attendance',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/buyer-priority', httpMethod: 'POST', isAuthRequired: true },
});
