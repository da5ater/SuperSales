import { validate as isUuid } from 'uuid';

import { MARKETING_CAMPAIGN, SHOOT_DECISION, uid } from 'src/ids';
import { type createApi, egpAmount, type Money, WITH_DELETED } from 'src/jobs/api';
import { cairoDayKey } from 'src/jobs/monthly-target';
import { campaigns, mayPlan } from 'src/marketing/campaigns';
import { channels } from 'src/marketing/release-contract';
import { mayReadResults, results } from 'src/marketing/results';
import { rankShoots, replayShoot } from 'src/marketing/shoot-analysis';
import type { Experiment, Launch, Proposal, ShootBoard, ShootReply, ShootRequest } from 'src/marketing/shoot-contract';
import { readShootInputs } from 'src/marketing/shoot-inputs';
import type { ViewerAccess } from 'src/roles/viewer';
import { textRevision } from 'src/vivia/update-guards';

type Api = ReturnType<typeof createApi>;
type Row = { id: string; version: string };
const invalid = { ok: false, reason: 'invalid' } as const;
const conflict = { ok: false, reason: 'conflict' } as const;
const forbidden = { ok: false, reason: 'forbidden' } as const;
const text = (value: string, length = 500) => typeof value === 'string' && value.trim() && value.length <= length && !value.includes('\0');
const day = (value: string) => typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) && new Date(value).toJSON()?.startsWith(value);
const valid = ({ test, method, hook, assigneeId }: Launch, today: string) =>
  ['reuse', 'recut'].includes(method) && text(hook) && isUuid(assigneeId) && test && Object.keys(test).length === 7 &&
  text(test.account, 160) && text(test.audience, 160) && channels.includes(test.channel) && test.format === 'REEL' &&
  Number.isSafeInteger(test.minimum) && test.minimum > 0 && day(test.startsOn) && day(test.endsOn) &&
  test.startsOn >= today && test.endsOn >= test.startsOn;

const readExperiment = (row: Row): Experiment | null => {
  try {
    const item = JSON.parse(row.version) as Experiment;
    return item?.action === 'accept' && item.id === row.id && item.cardId === uid('shoot.card.' + row.id)
      && isUuid(item.listingId) && Array.isArray(item.history) && valid(item, '2000-01-01') ? item : null;
  } catch { return null; }
};

// Check again after reserving the decision, including recovery from an interrupted create.
const materialize = async (api: Api, viewer: ViewerAccess, item: Experiment) => {
  const [listing] = await api.readWhereIn<{ status: string; askingPrice: Money }>(
    'listings', 'status askingPrice { amountMicros currencyCode }', 'id', [item.listingId]);
  if (listing?.status !== 'AVAILABLE' || egpAmount(listing.askingPrice) !== item.price) return false;
  const reply = await campaigns(api, viewer, {
    action: 'create', id: item.cardId, listingId: item.listingId, assigneeId: item.assigneeId, dueDate: item.test.startsOn, blocker: '',
  });
  return reply.ok;
};

const measure = async (
  api: Api, viewer: ViewerAccess, item: Experiment, row: Row, board: ShootBoard,
  request: Extract<ShootRequest, { action: 'record' | 'replay' }>, now: Date,
): Promise<ShootReply> => {
  const { next, evidence } = request;
  if (item.history.length !== request.revision) return conflict;
  if (evidence && (Object.keys(evidence).length !== 6 || typeof evidence.matched !== 'boolean' || !text(evidence.source, 160) || !text(evidence.controlVersion, 160) || !text(evidence.variantVersion, 160)
    || !Number.isSafeInteger(evidence.controlEligible) || !Number.isSafeInteger(evidence.variantEligible))) return invalid;
  const { startsOn, endsOn } = item.test;
  const report = await results(api, viewer, { action: 'results', campaignId: item.cardId, startsOn, endsOn }, now);
  if (!report.ok || report.results.listingId !== item.listingId) return conflict;
  const outcome = replayShoot(report.results, item.test, evidence);
  const versions = report.results.cuts.flatMap((cut) => cut.posts.map(({ receipt }) => ({
    version: receipt.version, label: (cut.subtitle || cut.cutId) + ' · ' + receipt.version.slice(0, 8),
  })));
  const reviewed = uid(JSON.stringify([item.id, report.results.revision, evidence, outcome]));
  if (request.action === 'record') {
    if (reviewed !== request.reviewed) return conflict;
    if (!next || !text(next)) return invalid;
    item.history.push({ at: now.toISOString(), outcome, evidence, next });
    const value = { version: JSON.stringify(item) };
    const written = await api.updateByValue('ShootDecision', 'ShootDecisions', [{ id: item.id, value }], (data) => data,
      textRevision('version', row.version));
    if (!written) return conflict;
  }
  return { ok: true, board, reviewed, outcome, versions };
};

export const shoots = async (api: Api, viewer: ViewerAccess, request: ShootRequest, now = new Date()): Promise<ShootReply> => {
  const { object, field } = SHOOT_DECISION;
  // The SDK substitutes proxies for default field IDs in the installed route.
  const fields = ['f8fdf65b-57ab-5bb5-a1f5-45bfeea3ea85', field.version];
  if (!mayPlan(viewer) || !mayReadResults(viewer) || !viewer.canRead(object)
    || !fields.every((id) => viewer.canReadField(object, id) && viewer.canUpdateField(object, id))) return forbidden;
  try {
    const inputs = await readShootInputs(api, viewer, now);
    if (!inputs) return forbidden;
    const { goal, candidates } = inputs;
    const today = cairoDayKey(now.toISOString())!;
    const rows = await api.readAll<Row>('shootDecisions', 'id version');
    const saved = new Map(rows.map((row) => [row.id, row]));
    const reserved = rows.map(readExperiment).filter((item): item is Experiment => !!item);
    const cards = await api.readWhereIn<{ id: string; listingId: string }>('marketingCampaigns', 'id listingId', 'id', reserved.map((item) => item.cardId));
    const exists = (item: Experiment) => cards.some((card) => card.id === item.cardId && card.listingId === item.listingId);
    const experiments = reserved.filter(exists);
    const ranked = rankShoots(candidates, goal.marketing ?? goal.gap, goal.heldRate);
    const all = ranked.map(({ results, score: _score, ...data }): Proposal => ({
      ...data,
      bestLabel: results?.cuts[0]?.cutId === data.best?.cutId ? 'A' : 'B',
      startsOn: results?.startsOn, endsOn: results?.endsOn,
      id: uid(JSON.stringify(['shoot', today.slice(0, 7), data.listingId, data.updatedAt, data.price, data.campaignId, results?.revision])),
    }));
    // A missing card may have been trashed. Never replace a recorded experiment, or
    // treat hidden trash as an abandoned reservation when the seat cannot inspect it.
    const missing = reserved.filter((entry) => !entry.history.length && !exists(entry) && all.some((choice) => choice.id === entry.id));
    const canInspectTrash = viewer.canSoftDelete?.(MARKETING_CAMPAIGN.object);
    const archived = missing.length && canInspectTrash
      ? await api.readWhereIn<{ id: string }>('marketingCampaigns', 'id', 'id', missing.map((item) => item.cardId), WITH_DELETED)
      : [];
    const interrupted = missing.filter((entry) => canInspectTrash && !archived.some((card) => card.id === entry.cardId));
    const expired = new Set(interrupted.filter((entry) => entry.test.startsOn < today).map((entry) => entry.id));
    const pending = interrupted.filter((entry) => !expired.has(entry.id));
    const board = { goal, pending, proposals: all.filter((item) => !saved.has(item.id) || expired.has(item.id)), experiments };
    if (request.action === 'suggest') return { ok: true, board };
    const row = saved.get(request.id);
    const item = experiments.find((entry) => entry.id === request.id);
    if (request.action === 'record' || request.action === 'replay') {
      return item && row ? await measure(api, viewer, item, row, board, request, now) : conflict;
    }
    if (!('reason' in request) || !text(request.reason)) return invalid;
    const choice = all.find(({ id }) => id === request.id);
    if (!choice) {
      // The client's snapshot can only explain a rejection. It never authorizes a write.
      if (request.action === 'accept' && request.expected) {
        const { listingId, price } = request.expected;
        const current = candidates.find((entry) => entry.listingId === listingId);
        if (!current) return { ...conflict, stale: 'unavailable' };
        if (current.price !== price) return { ...conflict, stale: 'price' };
      }
      return conflict;
    }
    const { name, listingId, price, id } = choice;
    const { reason, action } = request;
    let experiment: Experiment | undefined;
    if (action === 'accept') {
      if (!price || !valid(request, today)) return invalid;
      const { test, method, assigneeId, hook } = request;
      if (choice.best && (test.channel !== choice.best.channel || test.account !== choice.best.account)) return invalid;
      const [owner] = await api.readWhereIn('workspaceMembers', 'id', 'id', [assigneeId]);
      if (!owner) return invalid;
      experiment = { id, action, reason, method, assigneeId, hook, test, name, listingId, price,
        sourceId: choice.campaignId, sourceCut: reserved.find((entry) => entry.id === id)?.sourceCut ?? choice.best, cardId: uid('shoot.card.' + id), history: [] };
    } else if (action !== 'dismiss' && action !== 'retire') return invalid;
    const version = JSON.stringify(experiment ?? { id, action, reason, listingId });
    if (row && experiment && !item && !interrupted.some((entry) => entry.id === id)) return conflict;
    if (row && expired.has(id)) {
      // The original start date has passed without a card. Only one operator may revise the reservation.
      const written = await api.updateByValue('ShootDecision', 'ShootDecisions', [{ id, value: { version } }],
        (data) => data, textRevision('version', row.version));
      if (!written) return conflict;
    } else if (row && row.version !== version) return conflict;
    if (!row) {
      try {
        if (await api.createMany('ShootDecision', 'ShootDecisions', [{ id, name, version }]) !== 1) return conflict;
      } catch {
        const [winner] = await api.readWhereIn<Row>('shootDecisions', 'id version', 'id', [id]);
        if (winner?.version !== version) return conflict;
      }
    }
    if (experiment) {
      if (!await materialize(api, viewer, experiment)) return conflict;
      board.pending = pending.filter((entry) => entry.id !== id);
      if (!item) experiments.unshift(experiment);
    }
    board.proposals = board.proposals.filter((entry) => entry.id !== id);
    return { ok: true, board };
  } catch { return { ok: false, reason: 'failed' }; }
};
