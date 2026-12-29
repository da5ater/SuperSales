import type { InboundPolicy, limitedReplyFacts } from 'src/vivia/limited-replies';

type Target = { workspaceId: string; listingId: string; propertyId: string; revision: string };
type Choice = 'confirmed' | 'paused' | 'withdrawn';
type Offer = Target & { choice: Choice | null };
type Action =
  | { type: 'allow' | 'pause' | 'recover' | 'cancel' }
  | { type: 'withdraw'; confirmedName: string; stopMarketingAndReplies: true };

const present = (value: string) => typeof value === 'string' && value.trim().length > 0;

const current = (expected: Target, live: Target) =>
  (['workspaceId', 'listingId', 'propertyId', 'revision'] as const)
    .every(key => present(expected[key]) && expected[key] === live[key]);

// Return only the requested change. Recovery never authorizes publishing or replies.
export const changeOfferPolicy = (
  expected: Target, live: Offer & { name: string; canManage: boolean; available: boolean }, action: Action,
) => {
  if (action.type === 'cancel') return { result: 'cancelled' } as const;
  if (live.canManage !== true) return { result: 'forbidden' } as const;
  if (!current(expected, live)) return { result: 'stale' } as const;
  if (live.choice === 'withdrawn') {
    return action.type === 'recover' ? { result: 'change', choice: 'paused' } as const
      : { result: 'withdrawn' } as const;
  }
  switch (action.type) {
    case 'withdraw':
      if (live.available !== true) return { result: 'unavailable' } as const;
      if (!present(live.name) || action.confirmedName !== live.name || action.stopMarketingAndReplies !== true) {
        return { result: 'confirmation-required' } as const;
      }
      return { result: 'change', choice: 'withdrawn', stopMarketing: true } as const;
    case 'pause':
      return { result: 'change', choice: 'paused' } as const;
    case 'allow':
      return live.available === true ? { result: 'change', choice: 'confirmed' } as const
        : { result: 'unavailable' } as const;
    default:
      return { result: 'invalid-action' } as const;
  }
};

type Facts = Pick<NonNullable<Awaited<ReturnType<typeof limitedReplyFacts>>>, 'sizeM2' | 'floor' | 'askingPrice' | 'videoIds'>;
type Claim = { field: 'sizeM2' | 'floor' | 'askingPrice' } | { field: 'video'; id: string };
type ReplyContext = Offer & InboundPolicy & {
  available: boolean;
  unambiguous: boolean;
  fresh: boolean;
  alreadySent: boolean;
  permittedFacts: Facts | null;
};

// Re-evaluate with the live grant and its filtered facts at use time, including retries.
// Checklist progress is neither permission nor evidence for any individual claim.
export const decideOfferClaim = (expected: Target, live: ReplyContext, claim: Claim) => {
  if (!current(expected, live)) return 'stale';
  if (live.choice === 'withdrawn') return 'withdrawn';
  if (live.choice !== 'confirmed') return 'paused';
  if (live.available !== true) return 'unavailable';
  if (live.unambiguous !== true) return 'ambiguous';
  if (live.fresh !== true) return 'expired';
  if (live.alreadySent !== false) return 'duplicate';
  if (live.direction !== 'inbound' || live.audience !== 'direct' || live.channelAllowed !== true ||
      live.consent !== true || live.optedOut !== false || live.humanTakeover !== false || live.paused !== false) return 'restricted';
  const facts = live.permittedFacts;
  if (!facts) return 'no-grant';
  switch (claim.field) {
    case 'sizeM2':
      return facts.sizeM2 !== null && Number.isFinite(facts.sizeM2) && facts.sizeM2 > 0 ? 'allow' : 'unknown-size';
    case 'floor':
      return facts.floor !== null && Number.isInteger(facts.floor) && facts.floor >= 0 && facts.floor <= 2147483647 ? 'allow' : 'unknown-floor';
    case 'askingPrice': {
      const price = facts.askingPrice;
      return price?.currencyCode === 'EGP' && Number.isSafeInteger(price.amountMicros) && price.amountMicros > 0
        ? 'allow' : 'unknown-price';
    }
    case 'video':
      return present(claim.id) && facts.videoIds.includes(claim.id) ? 'allow' : 'no-public-video';
    default:
      return 'unsupported';
  }
};
