import { moneyText } from 'src/decisions/display';
import { type Money } from 'src/jobs/api';

// The جديد strip's rules, pure: which listings are new for a user, and what a card says about one. The I/O is
// in io.ts.

export const NEW_WINDOW_MS = 48 * 3_600_000;
export const MAX_CARDS = 30;

// A listing that is gone from the market is not news.
const OUT = new Set(['WITHDRAWN', 'SOLD']);

export type ListingRow = {
  id: string;
  name: string | null;
  createdAt: string;
  listedAt: string | null;
  status: string | null;
  dealType: string | null;
  askingPrice: Money;
  property: { area: { name: string | null } | null } | null;
  sourcedBy: { name: { firstName: string | null; lastName: string | null } | null } | null;
  createdBy: { name: string | null; source: string | null } | null;
};

export type Card = {
  id: string;
  name: string;
  unnamed?: boolean;
  area: string | null;
  price: string | null;
  deal: string | null;
  // Who sourced it, or who made the record; null when neither has a name.
  by: string | null;
  // Arabic channel (يدوي, API, ...); null for a source with no label.
  channel: string | null;
  photoUrl: string | null;
  // ISO: the later of createdAt and listedAt, the moment the card is new from.
  at: string;
};

const instant = (iso: string | null) => (iso === null ? null : Date.parse(iso));

// The moments a listing became news: when it was made and when it was listed. A listed date after `now` has not
// happened yet and counts for nothing.
const moments = (row: Pick<ListingRow, 'createdAt' | 'listedAt'>, now: Date) =>
  [instant(row.createdAt), instant(row.listedAt)].filter((time): time is number => time !== null && !Number.isNaN(time) && time <= now.getTime());

// The later of the two: what the strip sorts by. null when neither is a time that has happened.
export const newestAt = (row: Pick<ListingRow, 'createdAt' | 'listedAt'>, now: Date): number | null => {
  const times = moments(row, now);
  return times.length ? Math.max(...times) : null;
};

// New: made or listed within the last 48 hours, exactly 48 hours ago still counting. Wall-clock, not calendar days.
export const isNew = (row: Pick<ListingRow, 'createdAt' | 'listedAt'>, now: Date) => {
  const at = newestAt(row, now);
  return at !== null && at >= now.getTime() - NEW_WINDOW_MS;
};

// The listings new for one user, newest first (ties by id, so the order is stable): not WITHDRAWN or SOLD, and
// none this user has opened.
export const selectNew = (rows: readonly ListingRow[], seen: ReadonlySet<string>, now: Date, limit = MAX_CARDS): ListingRow[] =>
  rows
    .filter((row) => !seen.has(row.id) && !OUT.has(row.status ?? '') && isNew(row, now))
    .sort((a, b) => newestAt(b, now)! - newestAt(a, now)! || a.id.localeCompare(b.id))
    .slice(0, limit);

// Milliseconds until the first of these cards stops being new (a card is new through exactly 48 h, so it goes one
// second after), or null when there are none. The strip reloads then, since nothing else would tell it.
export const msUntilNextExpiry = (cards: readonly Pick<Card, 'at'>[], now: Date): number | null => {
  const left = cards.map((card) => Date.parse(card.at) + NEW_WINDOW_MS + 1000 - now.getTime()).filter((ms) => ms > 0);
  return left.length ? Math.min(...left) : null;
};

const DEAL: Record<string, string> = { SALE: 'بيع', RENT: 'إيجار' };

// createdBy.source: how the record got here. Twenty's own values, in Arabic; one with no label shows nothing.
export const CHANNEL: Record<string, string> = {
  MANUAL: 'يدوي',
  API: 'API',
  IMPORT: 'استيراد',
  APPLICATION: 'تطبيق',
  WORKFLOW: 'سير عمل',
};

const personName = (name: { firstName: string | null; lastName: string | null } | null | undefined) =>
  [name?.firstName, name?.lastName].filter(Boolean).join(' ').trim() || null;

export const toCard = (row: ListingRow, photoUrl: string | null, now: Date): Card => ({
  id: row.id,
  name: row.name?.trim() || 'عرض من غير اسم',
  unnamed: !row.name?.trim(),
  area: row.property?.area?.name ?? null,
  price:
    row.askingPrice?.amountMicros === null || row.askingPrice?.amountMicros === undefined
      ? null
      : moneyText({ amount: Number(row.askingPrice.amountMicros) / 1_000_000, currency: row.askingPrice.currencyCode }),
  deal: DEAL[row.dealType ?? ''] ?? null,
  by: personName(row.sourcedBy?.name) ?? (row.createdBy?.name?.trim() || null),
  channel: CHANNEL[row.createdBy?.source ?? ''] ?? null,
  photoUrl,
  at: new Date(newestAt(row, now)!).toISOString(),
});

// The user id inside an application access token (a JWT). The server minted the token for the signed-in caller
// of the route, so its payload is trusted without a check; null when it is not a token or names no user.
export const userIdOfToken = (token: string | undefined): string | null => {
  try {
    const payload = JSON.parse(Buffer.from(token?.split('.')[1] ?? '', 'base64url').toString('utf8')) as { userId?: unknown };
    return typeof payload.userId === 'string' && payload.userId ? payload.userId : null;
  } catch {
    return null;
  }
};
