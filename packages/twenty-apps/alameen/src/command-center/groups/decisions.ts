// The groups' decision (B15, #77): a request from a Facebook group waiting for our reply. The row shows the best
// offers we have for it and the post's link, offers the drafted reply to copy, and رديت closes it. A fast reply
// wins the buyer, so it is due two hours after the post went up.
import { type DecisionItem, type DecisionSpec, type Price } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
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

export const GROUPS_DECISIONS: Record<'request.nudge', DecisionSpec> = {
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
