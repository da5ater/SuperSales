// The offered log (#65): which listing was proposed to which buyer, when, and the answer. A Proposal is made
// by اتعرضت عليه on a new match (logProposal), by hand, or here for a match someone moved past جديدة on its own
// page. The match jobs read every proposed pair into planMatches' `taken`, so a buyer is never matched to a
// listing again once it was proposed to them, and a NEW match whose pair was proposed by hand becomes OFFERED,
// so اليوم does not ask to offer it again.
import { uid } from 'src/ids';
import { createOnce, type createApi, WITH_DELETED } from 'src/jobs/api';
import { pairKey } from 'src/jobs/match';

type Api = ReturnType<typeof createApi>;

export type Outcome = 'WAITING' | 'INTERESTED' | 'NOT_INTERESTED';

// The answer a match status stands for, for a match moved past جديدة without a Proposal.
export const OUTCOME_OF_STATUS: Readonly<Record<string, Outcome>> = {
  OFFERED: 'WAITING',
  INTERESTED: 'INTERESTED',
  NOT_INTERESTED: 'NOT_INTERESTED',
};

// Independent operators, the queue and reconciliation share one database key, even across wishes.
// Only an explicit repeat names the previous proposal the operator actually saw.
export const proposalId = (buyerId: string, listingId: string, previousId: string | null = null) =>
  uid(`proposal.pair.${pairKey(buyerId, listingId)}.${previousId ?? 'first'}`);

const legacyId = (matchId: string) => uid(`proposal.match.${matchId}`);

export type MatchState = {
  id: string;
  name: string | null;
  status: string;
  updatedAt: string;
  buyerId: string | null;
  listingId: string | null;
};
export type ProposedPair = { buyerId: string | null; listingId: string | null };

export type NewProposal = {
  id: string;
  name: string | null;
  buyerId: string;
  listingId: string;
  proposedAt: string;
  outcome: Outcome;
};

// The pairKeys of the proposals that name both a buyer and a listing.
export const proposedPairs = (proposals: readonly ProposedPair[]): Set<string> =>
  new Set(proposals.flatMap((p) => (p.buyerId && p.listingId ? [pairKey(p.buyerId, p.listingId)] : [])));

// For live matches on a listing: the Proposals to log for those moved past جديدة whose pair was never
// proposed (dated when the match last changed, the closest the job knows), and the NEW ones whose pair was
// proposed already, to mark OFFERED. A pair two matches share is logged once. A match on a sighting is left
// alone: the log is of listings.
export const planProposalSync = (matches: readonly MatchState[], proposed: ReadonlySet<string>) => {
  const logged = new Set(proposed);
  const create: NewProposal[] = [];
  const offered: string[] = [];
  for (const match of matches) {
    if (!match.buyerId || !match.listingId) continue;
    const pair = pairKey(match.buyerId, match.listingId);
    const outcome = OUTCOME_OF_STATUS[match.status];
    if (match.status === 'NEW') {
      if (proposed.has(pair)) offered.push(match.id);
    } else if (outcome && !logged.has(pair)) {
      logged.add(pair);
      // Twenty stores '' as null: an unnamed match leaves the name to nameProposals.
      create.push({ id: proposalId(match.buyerId, match.listingId), name: match.name || null, buyerId: match.buyerId, listingId: match.listingId, proposedAt: match.updatedAt, outcome });
    }
  }
  return { create, offered };
};

// Logs the plan: Proposals by buyer and listing (createOnce: one a person trashed is not made again), then the
// NEW matches to OFFERED, guarded on still NEW. Returns what it wrote.
export const syncProposals = async (api: Api, matches: readonly MatchState[], proposed: ReadonlySet<string>) => {
  const { create, offered } = planProposalSync(matches, proposed);
  const candidates = proposedPairs(create);
  const legacy = new Map<string, string>();
  for (const match of matches) {
    if (!match.buyerId || !match.listingId) continue;
    const pair = pairKey(match.buyerId, match.listingId);
    if (candidates.has(pair)) legacy.set(legacyId(match.id), pair);
  }
  const old = legacy.size ? await api.readWhereIn<{ id: string }>('proposals', 'id', 'id', [...legacy.keys()], WITH_DELETED) : [];
  const protectedPairs = new Set(old.map((row) => legacy.get(row.id)));
  const logged = await createOnce(api, 'Proposal', 'Proposals', create.filter((p) => !protectedPairs.has(pairKey(p.buyerId, p.listingId))));
  const marked = await api.updateByValue('Match', 'Matches', offered.map((id) => ({ id, value: true })), () => ({ status: 'OFFERED' }), 'status: { eq: NEW }');
  return { logged, marked, pairs: create.map((p) => pairKey(p.buyerId, p.listingId)) };
};

// اتعرضت عليه on a new match: the Proposal for it, now, waiting for the answer.
export const logProposal = async (api: Api, match: { id: string; name: string | null; buyerId: string; listingId: string }, now: Date, previousId: string | null = null) => {
  if (!previousId) {
    const existing = await api.readAll('proposals', 'id', `{ buyerId: { eq: "${match.buyerId}" } listingId: { eq: "${match.listingId}" } }`);
    if (existing.length) return 0;
    const old = await api.readWhereIn('proposals', 'id', 'id', [legacyId(match.id)], WITH_DELETED);
    if (old.length) return 0;
  }
  const proposal: NewProposal = {
    id: proposalId(match.buyerId, match.listingId, previousId),
    name: match.name || null,
    buyerId: match.buyerId,
    listingId: match.listingId,
    proposedAt: now.toISOString(),
    outcome: 'WAITING',
  };
  return createOnce(api, 'Proposal', 'Proposals', [proposal]);
};

type FullName = { firstName: string | null; lastName: string | null } | null;

// "buyer ← listing", or null while either is unknown.
export const proposalName = (buyer: FullName, listing: string | null): string | null => {
  const who = `${buyer?.firstName ?? ''} ${buyer?.lastName ?? ''}`.trim();
  return who && listing ? `${who} ← ${listing}` : null;
};

// A Proposal made with New is saved before its buyer and listing are picked, so it has no name: give it
// "buyer ← listing" once both are there. Only empty names are written, so a name someone typed stays.
export const nameProposals = async (api: Api): Promise<number> => {
  const unnamed = await api.readAll<{ id: string; buyer: { name: FullName } | null; listing: { name: string | null } | null }>(
    'proposals',
    'id buyer { name { firstName lastName } } listing { name }',
    '{ name: { is: NULL } }',
  );
  return api.updateByValue(
    'Proposal',
    'Proposals',
    unnamed.flatMap((p) => {
      const name = proposalName(p.buyer?.name ?? null, p.listing?.name ?? null);
      return name ? [{ id: p.id, value: name }] : [];
    }),
    // No "name is empty" guard, as in nameWishAreas: Twenty 2.9 builds it against the wrong table alias.
    (name) => ({ name }),
  );
};
