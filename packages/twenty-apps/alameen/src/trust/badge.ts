// The موثّق badge on a listing (#114). Pure. Three dated parts: the property's papers seen, our visit to it (only
// once Mohamed approved that exact time and photo), and the owner's last confirmation that it is still on offer. The
// badge means exactly that and nothing more ("papers seen" is not "papers legally clean"), and it lapses: it holds
// until the last confirmation plus LAPSE_DAYS of its deal type, so a stale listing loses it by itself.

export type DealType = 'SALE' | 'RENT';

// Mohamed's lapse periods, the same as the reconfirm calls (#75, #89).
export const LAPSE_DAYS: Readonly<Record<DealType, number>> = { SALE: 30, RENT: 14 };

const DAY_MS = 86_400_000;

// What the rule reads, as Twenty returns it: ISO dates, null when empty.
export type TrustInput = {
  status: string;
  dealType: string | null;
  lastConfirmedAt: string | null;
  visitedAt: string | null;
  // Twenty's FILES value: the visit photo, at most one.
  visitPhoto: VisitPhoto;
  // The visit key Mohamed approved (visitKey), null when none.
  visitApprovedFor: string | null;
  // The listing's property's; null when the listing has no property.
  papersCheckedAt: string | null;
};

export type TrustParts = { papers: Date | null; visited: Date | null; confirmed: Date | null };

// Earned: every part is there, so trustedUntil is too (it may already be past: lapsed). None: no end date at all.
export type TrustBadge =
  | { earned: true; parts: { papers: Date; visited: Date; confirmed: Date }; trustedUntil: Date }
  | { earned: false; parts: TrustParts; trustedUntil: null };

const dateOf = (iso: string | null) => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms);
};

export type VisitPhoto = readonly { fileId: string }[] | null | undefined;

// Names one visit: its time and its photo. Mohamed's approval stores the key he saw, so a changed time or a swapped
// photo is a new visit that needs a new approval, whatever order the edits came in. Null: no visit to approve yet
// (no time, or no photo).
export const visitKey = (visitedAt: string | null, visitPhoto: VisitPhoto) => {
  const at = dateOf(visitedAt);
  const fileId = visitPhoto?.[0]?.fileId;
  return at && fileId ? `${at.toISOString()}|${fileId}` : null;
};

const isDealType = (value: string | null): value is DealType => value === 'SALE' || value === 'RENT';

// `now` decides nothing stored: trustedUntil is absolute, so the badge lapses with no write. It only answers
// whether the badge shows at this moment (`showing`).
export const trustBadge = (input: TrustInput, now: Date): TrustBadge & { showing: boolean } => {
  const key = visitKey(input.visitedAt, input.visitPhoto);
  const visited = key !== null && input.visitApprovedFor === key ? dateOf(input.visitedAt) : null;
  const papers = dateOf(input.papersCheckedAt);
  const confirmed = dateOf(input.lastConfirmedAt);

  if (papers && visited && confirmed && input.status === 'AVAILABLE' && isDealType(input.dealType)) {
    const trustedUntil = new Date(confirmed.getTime() + LAPSE_DAYS[input.dealType] * DAY_MS);
    return { earned: true, parts: { papers, visited, confirmed }, trustedUntil, showing: isTrusted(trustedUntil, now) };
  }
  return { earned: false, parts: { papers, visited, confirmed }, trustedUntil: null, showing: false };
};

// Whether a stored end date shows the badge now.
export const isTrusted = (trustedUntil: Date | string | null | undefined, now: Date) => {
  if (!trustedUntil) return false;
  const ms = trustedUntil instanceof Date ? trustedUntil.getTime() : Date.parse(trustedUntil);
  return !Number.isNaN(ms) && ms > now.getTime();
};

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

// A badge date as people say it, on Desouk's calendar day: "10 ديسمبر".
export const dayLabel = (date: Date | string) => {
  const [, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(date)).split('-').map(Number);
  return `${day} ${MONTHS[month - 1]}`;
};
