// The groups' decision (B15, #77): a request from a Facebook group waiting for our reply. The row shows the best
// offers we have for it and the post's link, offers the drafted reply to copy, and رديت closes it. A fast reply
// wins the buyer, so it is due two hours after the post went up.
import { type DecisionItem, type DecisionSpec, type Price } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
import { AUTO_MIN_MARKED, AUTO_MIN_RATE, templateScores, type TemplateScore } from 'src/groups/agent';
import { postUrl } from 'src/groups/ingest';
import { GROUP, GROUP_POST, WISH } from 'src/ids';
import { type Money } from 'src/jobs/api';

const REPLY_WITHIN_MS = 2 * 60 * 60 * 1000;

const budget = (money: Money): Price =>
  money?.amountMicros === null || money?.amountMicros === undefined ? { amount: null, currency: null } : { amount: Number(money.amountMicros) / 1_000_000, currency: money.currencyCode };

type OpenRequest = {
  id: string;
  name: string | null;
  postId: string;
  postedAt: string | null;
  createdAt: string;
  template: string | null;
  draftReply: string | null;
  topMatches: string | null;
  replyStatus: string;
  group: { name: string | null; url: { primaryLinkUrl: string | null } | null } | null;
  wish: { name: string | null; budgetMax: Money } | null;
};

const FIELDS =
  'id name postId postedAt createdAt template draftReply topMatches replyStatus group { name url { primaryLinkUrl } } wish { name budgetMax { amountMicros currencyCode } }';

// A short fingerprint of what the row shows, so a skip holds until the draft or the matches change.
const fingerprint = (text: string) => {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(16);
};

// A top-match line is "name · price · fit" (sort-run's topMatches); the name is the offer's own and is isolated so
// its direction cannot reorder the rest. The name may hold " · " itself, so the last two parts are ours.
const matchLine = (line: string) => {
  const parts = line.split(' · ');
  return parts.length < 3 ? isolate(line) : [isolate(parts.slice(0, -2).join(' · ')), ...parts.slice(-2)].join(' · ');
};

export const requestItem = (post: OpenRequest): DecisionItem => {
  const link = postUrl(post.group?.url?.primaryLinkUrl, post.postId);
  const wish = (post.wish?.name ?? post.name ?? '').trim();
  return {
    recordId: post.id,
    version: `${post.replyStatus}-${post.template ?? 'none'}-${fingerprint(`${post.draftReply ?? ''}\n${post.topMatches ?? ''}`)}`,
    line: `طلب في ${isolate(post.group?.name?.trim() || 'جروب')}${wish ? `: ${isolate(wish)}` : ''}`,
    detail: [...(post.topMatches ? post.topMatches.split('\n').map(matchLine) : ['مفيش مطابق دلوقتي']), ...(link ? [link] : [])].join(' · '),
    money: budget(post.wish?.budgetMax ?? null),
    dueAt: new Date(new Date(post.postedAt ?? post.createdAt).getTime() + REPLY_WITHIN_MS).toISOString(),
    open: { subject: 'groupPost', id: post.id },
    copy: post.draftReply,
  };
};

const TEMPLATE_LABEL: Record<string, string> = { MATCH: 'عندنا مطابق', BROKER: 'رقم سمسار', NO_MATCH: 'مفيش مطابق' };

type AgentReply = {
  id: string;
  postId: string;
  agentAction: 'WOULD_DM' | 'WOULD_COMMENT';
  agentReply: string | null;
  agentAt: string | null;
  createdAt: string;
  template: string | null;
  group: { name: string | null } | null;
};

const percent = (rate: number) => `${Math.round(rate * 100)}%`;

// The template's record so far, from Mohamed's marks.
const scoreLine = (template: string | null, scores: Record<string, TemplateScore>) => {
  const score = template ? scores[template] : undefined;
  const name = TEMPLATE_LABEL[template ?? ''] ?? 'رد';
  if (!score) return `${name}: لسه محدش قيّمه · محتاج ${AUTO_MIN_MARKED} بـ ${percent(AUTO_MIN_RATE)} عشان يشتغل لوحده`;
  const record = `${name}: ${score.right} صح من ${score.marked}`;
  return score.autoReady ? `${record} · جاهز يشتغل لوحده` : `${record} · محتاج ${AUTO_MIN_MARKED} بـ ${percent(AUTO_MIN_RATE)} عشان يشتغل لوحده`;
};

export const replyCheckItem = (post: AgentReply, scores: Record<string, TemplateScore>): DecisionItem => ({
  recordId: post.id,
  version: `${post.agentAction}-${post.agentAt ?? ''}`,
  line: `الوكيل كان هيبعت ${post.agentAction === 'WOULD_DM' ? 'رسالة' : 'تعليق'} على طلب في ${isolate(post.group?.name?.trim() || 'جروب')}`,
  detail: scoreLine(post.template, scores),
  money: { amount: null, currency: null },
  dueAt: null,
  open: { subject: 'groupPost', id: post.id },
  copy: post.agentReply,
});

export const GROUPS_DECISIONS: Record<'request.nudge' | 'reply.check', DecisionSpec> = {
  // Shadow mode (nothing was sent): the agent's would-send waits for Mohamed's mark. صح here; غلط is marked by
  // editing the post (تقييم الوكيل: غلط), which also takes it off this list.
  'reply.check': {
    label: 'رد الوكيل',
    urgency: 1,
    access: { objects: [GROUP_POST.object, GROUP.object], fields: [], money: [] },
    approve: {
      label: 'صح',
      // Guarded on the agent's decision still standing; Twenty 2.9 cannot guard an app object's update on
      // `agentMark is NULL`, so a click after a mark by hand is the one race left.
      run: async (api, recordId) => {
        const { updateGroupPosts } = await api.gql<{ updateGroupPosts: { id: string }[] }>(
          `mutation($data: GroupPostUpdateInput!) { updateGroupPosts(filter: { and: [{ id: { eq: ${JSON.stringify(recordId)} } }, { agentAction: { in: [WOULD_DM, WOULD_COMMENT] } }] }, data: $data) { id } }`,
          { data: { agentMark: 'RIGHT' } },
        );
        return updateGroupPosts.length > 0;
      },
    },
    read: async (api) => {
      // One query for the open ones and one for every mark: never one root field twice in a document.
      const open = await api.readAll<AgentReply>(
        'groupPosts',
        'id postId agentAction agentReply agentAt createdAt template group { name }',
        '{ agentAction: { in: [WOULD_DM, WOULD_COMMENT] }, agentMark: { is: NULL } }',
      );
      if (!open.length) return [];
      const marks = await api.readAll<{ template: string | null; agentMark: 'RIGHT' | 'WRONG' | null }>('groupPosts', 'template agentMark', '{ agentMark: { is: NOT_NULL } }');
      const scores = templateScores(marks);
      return open.map((post) => replyCheckItem(post, scores));
    },
  },
  'request.nudge': {
    label: 'طلب من جروب',
    urgency: 3,
    access: { objects: [GROUP_POST.object, GROUP.object, WISH.object], fields: [], money: [{ object: WISH.object, field: WISH.field.budgetMax }] },
    approve: {
      label: 'رديت',
      // Guarded on the post still waiting: of two clicks, or a click after someone marked it by hand, one writes.
      run: async (api, recordId) => {
        const { updateGroupPosts } = await api.gql<{ updateGroupPosts: { id: string }[] }>(
          `mutation($data: GroupPostUpdateInput!) { updateGroupPosts(filter: { and: [{ id: { eq: ${JSON.stringify(recordId)} } }, { replyStatus: { eq: OPEN } }] }, data: $data) { id } }`,
          { data: { replyStatus: 'REPLIED' } },
        );
        return updateGroupPosts.length > 0;
      },
    },
    read: async (api) => (await api.readAll<OpenRequest>('groupPosts', FIELDS, '{ label: { eq: REQUEST }, replyStatus: { eq: OPEN } }')).map(requestItem),
  },
};
