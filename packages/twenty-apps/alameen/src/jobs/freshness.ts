// The listing freshness chain as a table on the age of lastConfirmedAt. Only the job moves a status,
// and only AVAILABLE → UNCONFIRMED → WITHDRAWN; RESERVED, SOLD and WITHDRAWN never move.

export const UNCONFIRM_DAYS = 30;
// Mohamed, 2026-12-06: the escalation call 7 days after unconfirmed, withdrawn 14 days after it.
export const ESCALATE_DAYS = UNCONFIRM_DAYS + 7;
export const WITHDRAW_DAYS = UNCONFIRM_DAYS + 14;

const DAY_MS = 86_400_000;

export type ListingStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'WITHDRAWN' | 'UNCONFIRMED';
export type FreshnessStep = 'none' | 'unconfirm' | 'escalate' | 'withdraw';

export const freshnessStep = (
  listing: { status: ListingStatus; lastConfirmedAt: Date; hasEscalationTask: boolean },
  now: Date,
): FreshnessStep => {
  const age = now.getTime() - listing.lastConfirmedAt.getTime();

  if (listing.status === 'AVAILABLE') return age >= UNCONFIRM_DAYS * DAY_MS ? 'unconfirm' : 'none';
  if (listing.status !== 'UNCONFIRMED') return 'none';
  if (age >= WITHDRAW_DAYS * DAY_MS) return 'withdraw';
  if (age >= ESCALATE_DAYS * DAY_MS && !listing.hasEscalationTask) return 'escalate';
  return 'none';
};

// The oldest lastConfirmedAt that can still need no step: the job reads only listings older than this.
export const staleBefore = (now: Date) => new Date(now.getTime() - UNCONFIRM_DAYS * DAY_MS);
