// The group reply agent's rules (B15 slice 6, #77), pure. It runs in shadow mode: it decides what it WOULD send to a
// request post and logs it; nothing goes to Facebook. Mohamed marks each decision right or wrong, and a template
// that is right often enough, over enough marks, has earned going out on its own.
export type ReplyMode = 'PUBLIC_OK' | 'DM_ONLY' | 'SKIP';
export type AgentAction = 'WOULD_DM' | 'WOULD_COMMENT' | 'SKIPPED';
export type HoldReason = 'draft' | 'hours' | 'cap' | 'gap';

export const REPLY_RULES = {
  dailyCap: 20,
  startHour: 9,
  endHour: 21,
  timeZone: 'Africa/Cairo',
  maxAgeHours: 24,
  minGapMinutes: 5,
  maxGapMinutes: 20,
} as const;

export const AUTO_MIN_MARKED = 30;
export const AUTO_MIN_RATE = 0.95;

// The worker's own clock is not Cairo's: the hour and the day are always read through Intl with the zone named.
const cairoParts = (now: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: REPLY_RULES.timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  ) as Record<'year' | 'month' | 'day' | 'hour', string>;

export const cairoHour = (now: Date) => Number(cairoParts(now).hour);
// YYYY-MM-DD of the Cairo calendar day.
export const cairoDay = (now: Date) => {
  const { year, month, day } = cairoParts(now);
  return `${year}-${month}-${day}`;
};

const hash = (text: string) => {
  let value = 5381;
  for (let i = 0; i < text.length; i++) value = ((value << 5) + value + text.charCodeAt(i)) | 0;
  return value >>> 0;
};

// The wait after the last would-send, 5 to 20 minutes. Derived from that post's id, not random, so a test and the
// verify steps can say what it is; a person watching still sees uneven gaps.
export const gapMinutes = (lastPostId: string) =>
  REPLY_RULES.minGapMinutes + (hash(lastPostId) % (REPLY_RULES.maxGapMinutes - REPLY_RULES.minGapMinutes + 1));

export type AgentPost = { id: string; draftReply: string | null; postedAt: string | null; createdAt: string };
export type AgentState = {
  // Would-sends already decided on this Cairo day (SKIPPED ones are not sends).
  sentToday: number;
  last: { postId: string; at: string } | null;
};
export type Decision = { action: AgentAction; reply: string } | { hold: HoldReason };

const ACTION_OF_MODE: Record<ReplyMode, AgentAction> = { DM_ONLY: 'WOULD_DM', PUBLIC_OK: 'WOULD_COMMENT', SKIP: 'SKIPPED' };

// A post older than maxAgeHours is SKIPPED, not held: a held post would be looked at again by every run, and a reply
// to a day-old request has lost its race anyway. That check comes before the hours, so stale posts clear at night too.
export const decide = (post: AgentPost, group: { replyMode: ReplyMode }, state: AgentState, now: Date): Decision => {
  const reply = post.draftReply?.trim() ?? '';
  // Age first: a post whose draft someone cleared would otherwise be held, and read first, by every run for ever.
  const ageMs = now.getTime() - new Date(post.postedAt ?? post.createdAt).getTime();
  if (ageMs > REPLY_RULES.maxAgeHours * 3_600_000) return { action: 'SKIPPED', reply };
  if (!reply) return { hold: 'draft' };
  const action = ACTION_OF_MODE[group.replyMode] ?? 'WOULD_DM';
  if (action === 'SKIPPED') return { action, reply };
  const hour = cairoHour(now);
  if (hour < REPLY_RULES.startHour || hour >= REPLY_RULES.endHour) return { hold: 'hours' };
  if (state.sentToday >= REPLY_RULES.dailyCap) return { hold: 'cap' };
  if (state.last && now.getTime() - new Date(state.last.at).getTime() < gapMinutes(state.last.postId) * 60_000) return { hold: 'gap' };
  return { action, reply };
};

export type TemplateScore = { right: number; marked: number; rate: number; autoReady: boolean };

// Per template, from Mohamed's marks: auto only after enough marks at a high enough rate.
export const templateScores = (marks: readonly { template: string | null; agentMark: 'RIGHT' | 'WRONG' | null }[]): Record<string, TemplateScore> => {
  const counts = new Map<string, { right: number; marked: number }>();
  for (const { template, agentMark } of marks) {
    if (!template || !agentMark) continue;
    const count = counts.get(template) ?? { right: 0, marked: 0 };
    count.marked++;
    if (agentMark === 'RIGHT') count.right++;
    counts.set(template, count);
  }
  return Object.fromEntries(
    [...counts].map(([template, { right, marked }]) => [template, { right, marked, rate: right / marked, autoReady: marked >= AUTO_MIN_MARKED && right / marked >= AUTO_MIN_RATE }]),
  );
};
