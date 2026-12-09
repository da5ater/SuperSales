import { uid } from 'src/ids';

// The listing freshness chain. Only the job moves a status, and only AVAILABLE → UNCONFIRMED → WITHDRAWN;
// RESERVED, SOLD and WITHDRAWN never move. Freshness is about the owner still being there, so it covers
// sale and rent listings alike.

export const UNCONFIRM_DAYS = 30;
// Mohamed, 2026-12-06: the escalation call 7 days after unconfirmed, withdrawn 14 days after it. Both count
// from the day the job unconfirmed the listing, so a listing found long past 30 days still gets its two weeks.
export const ESCALATE_DAYS = 7;
export const WITHDRAW_DAYS = 14;

const DAY_MS = 86_400_000;

export type ListingStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'WITHDRAWN' | 'UNCONFIRMED';
export type FreshnessStep = 'none' | 'unconfirm' | 'escalate' | 'withdraw';

export const FRESHNESS_TASKS = {
  call: 'اتصل بالمالك وأكد العرض',
  escalation: 'العرض لسه مش متأكد: اتصل تاني',
} as const;
export type FreshnessTaskKind = keyof typeof FRESHNESS_TASKS;

// Task.taskKind of each freshness task: the اليوم page and this job find them by it, not by title.
export const FRESHNESS_TASK_KIND = {
  call: 'OWNER_CALL',
  escalation: 'OWNER_ESCALATION',
} as const satisfies Record<FreshnessTaskKind, string>;

export type Period = { id: string; lastConfirmedAt: Date };

// A task's id comes from its listing, its kind and the confirmation it follows up, so "find before create"
// is a lookup by id, and confirming the listing again starts a new period whose tasks get new ids.
export const freshnessTaskId = (listing: Period, kind: FreshnessTaskKind) =>
  uid(`freshness.${kind}.${listing.id}.${listing.lastConfirmedAt.toISOString()}`);

// unconfirmedAt is when the job unconfirmed the listing: the createdAt of this period's call task, null
// when there is none yet (a listing a person set to UNCONFIRMED gets its call task, and its clock, now).
export const freshnessStep = (
  listing: { status: ListingStatus; lastConfirmedAt: Date; unconfirmedAt: Date | null; hasEscalationTask: boolean },
  now: Date,
): FreshnessStep => {
  if (now.getTime() - listing.lastConfirmedAt.getTime() < UNCONFIRM_DAYS * DAY_MS) return 'none';
  if (listing.status === 'AVAILABLE') return 'unconfirm';
  if (listing.status !== 'UNCONFIRMED') return 'none';
  if (listing.unconfirmedAt === null) return 'unconfirm';

  const sinceUnconfirmed = now.getTime() - listing.unconfirmedAt.getTime();
  if (sinceUnconfirmed >= WITHDRAW_DAYS * DAY_MS) return 'withdraw';
  if (sinceUnconfirmed >= ESCALATE_DAYS * DAY_MS && !listing.hasEscalationTask) return 'escalate';
  return 'none';
};

// An open freshness task is done once its listing is withdrawn or confirmed again (a new lastConfirmedAt
// makes the task's period an old one).
export const isTaskSettled = (taskId: string, listing: Period & { status: ListingStatus }) =>
  listing.status === 'WITHDRAWN' ||
  !(Object.keys(FRESHNESS_TASKS) as FreshnessTaskKind[]).some((kind) => freshnessTaskId(listing, kind) === taskId);

// The newest lastConfirmedAt that is stale: the job reads only listings confirmed before this.
export const staleBefore = (now: Date) => new Date(now.getTime() - UNCONFIRM_DAYS * DAY_MS);

// Who gets the call tasks (#75): the member whose login is CALL_ASSIGNEE_EMAIL; with it unset, the only
// member when there is exactly one; otherwise nobody. A set email that matches no member assigns nobody,
// rather than guessing.
export const callAssignee = (members: readonly { id: string; userEmail: string | null }[], email: string | undefined): string | null => {
  const wanted = email?.trim().toLowerCase();
  if (wanted) return members.find((m) => m.userEmail?.trim().toLowerCase() === wanted)?.id ?? null;
  return members.length === 1 ? members[0].id : null;
};
