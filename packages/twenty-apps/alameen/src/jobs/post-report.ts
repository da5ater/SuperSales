import { POST_CHANNELS } from 'src/posts/channels';

// The per-post report on القمع (B11 slice 4, #111): for each post or ad that brought leads, how many leads came,
// how many we replied to, how many went to a viewing, and how many made a deal. Each count is people, so no column
// passes the leads; a later column can pass an earlier one (a deal can close without a logged viewing).

export type ReportLead = { id: string; sourcePostId: string | null; firstReplyAt: string | null; leadSource: string | null };
export type ReportPost = { id: string; name: string | null; channel: string | null; postedAt: string | null };

export type PostReportRow = {
  postId: string;
  name: string;
  unnamed?: boolean;
  channelLabel: string;
  postedAt: string | null;
  // a lead of it came in as إعلان: the post ran as a paid ad
  ad: boolean;
  leads: number;
  replied: number;
  viewings: number;
  deals: number;
};

export type PostReport = { rows: PostReportRow[]; total: Omit<PostReportRow, 'postId' | 'name' | 'channelLabel' | 'postedAt' | 'ad'>; hidden: number };

// The widget shows the best posts first; the rest are one "and N more" line.
export const SHOWN_POSTS = 20;
// Person.leadSource value of a lead that came from a paid ad.
export const AD_SOURCE = 'AD';
// Viewing.status of a viewing that took place; Deal.stage of a deal that is off.
export const VIEWING_DONE = 'DONE';
export const DEAL_OFF = 'FELL_THROUGH';

const CHANNEL_LABEL: ReadonlyMap<string, string> = new Map(POST_CHANNELS.map(([key, label]) => [key, label]));

// `viewed`: people who were the buyer on a viewing that took place. `dealt`: people who were the buyer or the
// seller on a deal that did not fall through. A lead whose post was deleted is left out with the post.
export const postReport = (
  posts: readonly ReportPost[],
  leads: readonly ReportLead[],
  viewed: ReadonlySet<string>,
  dealt: ReadonlySet<string>,
): PostReport => {
  const byPost = new Map<string, ReportLead[]>();
  for (const lead of leads) {
    if (!lead.sourcePostId) continue;
    byPost.set(lead.sourcePostId, [...(byPost.get(lead.sourcePostId) ?? []), lead]);
  }

  const all = posts.flatMap((post): PostReportRow[] => {
    const own = byPost.get(post.id);
    if (!own?.length) return [];
    return [
      {
        postId: post.id,
        name: post.name?.trim() || 'منشور من غير اسم',
        unnamed: !post.name?.trim(),
        channelLabel: (post.channel && CHANNEL_LABEL.get(post.channel)) || '-',
        postedAt: post.postedAt,
        ad: own.some((lead) => lead.leadSource === AD_SOURCE),
        leads: own.length,
        replied: own.filter((lead) => lead.firstReplyAt !== null).length,
        viewings: own.filter((lead) => viewed.has(lead.id)).length,
        deals: own.filter((lead) => dealt.has(lead.id)).length,
      },
    ];
  });

  // Deals first: the report answers "which post do I put money behind?".
  const sorted = [...all].sort(
    (a, b) => b.deals - a.deals || b.viewings - a.viewings || b.leads - a.leads || (b.postedAt ?? '').localeCompare(a.postedAt ?? ''),
  );
  const sum = (key: 'leads' | 'replied' | 'viewings' | 'deals') => all.reduce((total, row) => total + row[key], 0);

  return {
    rows: sorted.slice(0, SHOWN_POSTS),
    total: { leads: sum('leads'), replied: sum('replied'), viewings: sum('viewings'), deals: sum('deals') },
    hidden: Math.max(0, sorted.length - SHOWN_POSTS),
  };
};
