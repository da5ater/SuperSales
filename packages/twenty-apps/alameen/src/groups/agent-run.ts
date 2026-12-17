// The I/O of the group reply agent (B15 slice 6): group-reply decides what it would send, and the checkpoint route
// turns the replies switch off. Nothing here leaves Twenty.
import { switchId } from 'src/command-center/jobs';
import { type ModuleContract } from 'src/command-center/contract';
import { cairoDay, decide, type HoldReason, type ReplyMode, type AgentState } from 'src/groups/agent';
import { setSwitch } from 'src/health/io';
import { WITH_DELETED, type createApi } from 'src/jobs/api';

type Api = ReturnType<typeof createApi>;

export const REPLY_LIMIT = 1;
const READ_LIMIT = 200;

type PendingPost = {
  id: string;
  postedAt: string | null;
  createdAt: string;
  draftReply: string | null;
  group: { replyMode: ReplyMode } | null;
};

export const runGroupReply = async (api: Api, { now, limit = REPLY_LIMIT, budgetMs = Infinity }: { now: Date; limit?: number; budgetMs?: number }) => {
  const started = Date.now();
  const summary = { decided: 0, wouldSend: 0, skipped: 0, held: { hours: 0, cap: 0, gap: 0 }, apiCalls: 0 };
  const { groupPosts } = await api.gql<{ groupPosts: { edges: { node: PendingPost }[] } }>(
    `query { groupPosts(first: ${READ_LIMIT}, filter: { and: [{ label: { eq: REQUEST } }, { replyStatus: { eq: OPEN } }, { template: { is: NOT_NULL } }, { agentAction: { is: NULL } }] }, orderBy: [{ postedAt: AscNullsFirst }]) {
      edges { node { id postedAt createdAt draftReply group { replyMode } } } } }`,
  );
  const posts = groupPosts.edges.map((edge) => edge.node);
  if (!posts.length) return { ...summary, apiCalls: api.calls() };

  // The would-sends of the last two days, newest first: today's count and the last one's time. Cairo's day is
  // found by Intl on each row, so no day boundary is computed here.
  const since = new Date(now.getTime() - 48 * 3_600_000).toISOString();
  const sent = await api.readAll<{ id: string; agentAt: string }>(
    'groupPosts',
    'id agentAt',
    `{ agentAction: { in: [WOULD_DM, WOULD_COMMENT] }, agentAt: { gte: ${JSON.stringify(since)} } }`,
  );
  sent.sort((a, b) => b.agentAt.localeCompare(a.agentAt));
  const today = cairoDay(now);
  const state: AgentState = {
    sentToday: sent.filter((row) => cairoDay(new Date(row.agentAt)) === today).length,
    last: sent[0] ? { postId: sent[0].id, at: sent[0].agentAt } : null,
  };

  for (const post of posts) {
    // The rest wait for the next run: the first run after a deploy can skip a backlog of 200 stale posts one write each.
    if (summary.wouldSend >= limit || Date.now() - started > budgetMs) break;
    const decision = decide(post, { replyMode: post.group?.replyMode ?? 'DM_ONLY' }, state, now);
    if ('hold' in decision) {
      if (decision.hold !== 'draft') summary.held[decision.hold as Exclude<HoldReason, 'draft'>]++;
      continue;
    }
    // Guarded on the post still undecided, by its DATE_TIME agentAt (an `is NULL` on a TEXT field also matches ''
    // and broke in sort-run; on a DATE_TIME it builds plain SQL, as publish-run's claim does), so two runs that
    // overlap decide a post once.
    const written = await api.updateByValue(
      'GroupPost',
      'GroupPosts',
      [{ id: post.id, value: { agentAction: decision.action, agentReply: decision.reply, agentAt: now.toISOString() } }],
      (data) => data,
      ', replyStatus: { eq: OPEN }, agentAt: { is: NULL }',
    );
    if (!written) continue;
    summary.decided++;
    if (decision.action === 'SKIPPED') summary.skipped++;
    else {
      summary.wouldSend++;
      state.sentToday++;
      state.last = { postId: post.id, at: now.toISOString() };
    }
  }
  return { ...summary, apiCalls: api.calls() };
};

export const PAUSE_REASON_MAX = 200;

// The desktop watcher hit Facebook's checkpoint: turn the replies switch off, once. Reads the row's current
// version first so setSwitch's guard passes; an already-off switch writes nothing.
export const pauseReplies = async (api: Api, modules: readonly ModuleContract[], body: unknown, now: Date, retried = false): Promise<{ ok: true; alreadyOff?: true } | { error: string }> => {
  const reason = (body as { reason?: unknown } | null)?.reason;
  if (typeof reason !== 'string' || !reason.trim() || reason.length > PAUSE_REASON_MAX) return { error: 'reason must be a text of at most 200 characters' };
  const id = switchId('groups', 'replies');
  const [row] = await api.readAll<{ off: boolean; version: string | null; deletedAt: string | null }>('opsSwitches', 'off version deletedAt', `{ id: { eq: "${id}" }, ${WITH_DELETED} }`);
  if (row && !row.deletedAt && row.off) return { ok: true, alreadyOff: true };
  const answer = await setSwitch(api, modules, { module: 'groups', key: 'replies', off: true, version: (row && !row.deletedAt ? row.version : null) || null }, `فيسبوك: ${reason.trim()}`, now);
  if (answer.ok) return { ok: true };
  // Someone flipped it between the read and the write: off is always the safe side, so read it again and try once more.
  if (retried) return { error: answer.reason };
  return pauseReplies(api, modules, body, now, true);
};
