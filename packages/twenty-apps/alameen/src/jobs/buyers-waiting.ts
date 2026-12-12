// "N buyers looking for exactly this" on a Listing or Property page (#66), counted from the Matches the match
// jobs already made (src/jobs/match.ts): no matching rule of its own. A buyer counts while one of their Matches
// to the offer is still open (جديدة, اتعرضت عليه or مهتم), its wish is still active and they are not lost, the
// same wish and buyer conditions matchFit asks before it makes a Match. Each buyer counts once, however many
// wishes or offers (a property's listings and sightings) bring them.
import { type Fit } from 'src/jobs/match';

export type MatchStatus = 'NEW' | 'OFFERED' | 'INTERESTED' | 'NOT_INTERESTED' | 'DISMISSED';

export type WaitingMatch = {
  status: MatchStatus;
  fit: Fit;
  buyer: { id: string; name: string; buyerStage: string | null } | null;
  wish: { status: string } | null;
};

export type WaitingBuyer = { id: string; name: string; fit: Fit; status: MatchStatus };

const OPEN: readonly MatchStatus[] = ['NEW', 'OFFERED', 'INTERESTED'];
// The closest fit first: in budget, then a bit over, then the ones someone has to read.
const FIT_RANK: Record<Fit, number> = { EXACT: 0, OVER_BUDGET: 1, PRICE_UNKNOWN: 2, OTHER_CURRENCY: 3 };
// Within one buyer, the furthest along their matches got.
const STATUS_RANK: Record<MatchStatus, number> = { INTERESTED: 0, OFFERED: 1, NEW: 2, NOT_INTERESTED: 3, DISMISSED: 4 };

const better = (a: WaitingBuyer, b: WaitingBuyer) => FIT_RANK[a.fit] - FIT_RANK[b.fit] || STATUS_RANK[a.status] - STATUS_RANK[b.status];

// One row per waiting buyer with their best match's fit and status, the closest fit first, then by name.
export const waitingBuyers = (matches: readonly WaitingMatch[]): WaitingBuyer[] => {
  const byBuyer = new Map<string, WaitingBuyer>();
  for (const match of matches) {
    const { buyer, wish } = match;
    if (!buyer || buyer.buyerStage === 'LOST' || wish?.status !== 'ACTIVE' || !OPEN.includes(match.status)) continue;
    const row: WaitingBuyer = { id: buyer.id, name: buyer.name, fit: match.fit, status: match.status };
    const seen = byBuyer.get(buyer.id);
    if (!seen || better(row, seen) < 0) byBuyer.set(buyer.id, row);
  }
  return [...byBuyer.values()].sort((a, b) => better(a, b) || a.name.localeCompare(b.name, 'ar'));
};
