import { LISTING } from 'src/ids';
import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import type { InventoryGap } from 'src/jobs/inventory-gap';
import { monthlyOverview } from 'src/jobs/monthly-overview';
import { releasePlan } from 'src/jobs/release-plan';
import type { Enquiry } from 'src/marketing/enquiry';
import { type Entry, inboxSeal, metricsSeal, trusted } from 'src/marketing/release-delivery';
import { canPlan } from 'src/marketing/releases';
import { results } from 'src/marketing/results';
import { type Observation, type Results, summarize } from 'src/marketing/results-contract';
import type { ShootInputs, ShootListing } from 'src/marketing/shoot-contract';
import { newestAt } from 'src/pulse/new-listings';
import type { ViewerAccess } from 'src/roles/viewer';

type Listing = {
  id: string; name: string | null; status: string; askingPrice: Money;
  createdAt: string; listedAt: string | null; updatedAt: string;
};
type Campaign = {
  id: string; listingId: string;
  releasePlan: { entries: Entry[]; inbox?: { threads: Enquiry[]; seal: string }; observations?: { data: Observation; seal: string }[] } | null;
};

const localDemand = (inventory: InventoryGap | null, listingId: string) => {
  const home = inventory?.homes.find((item) => item.listingId === listingId);
  if (!inventory || !home) return null;
  return inventory.buyers.filter((buyer) => !buyer.matchIds.length && buyer.wishes.some((wish) =>
    wish.dealType === home.dealType && wish.areaIds.includes(home.areaId)
    && (!wish.propertyTypes.length || wish.propertyTypes.includes(home.propertyType)))).length;
};

// Only aggregate signed turns that #270 attributed in the selected period. Never return buyer text.
const priceQuestions = (campaign: Campaign | undefined, evidence: Results | null) => {
  const inbox = campaign?.releasePlan?.inbox;
  if (!campaign || !inbox?.seal || !evidence || evidence.unknown || inbox.seal !== inboxSeal(campaign.id, inbox.threads)) return null;
  const ids = new Set(evidence.cuts.flatMap((cut) => cut.paths.flatMap((path) => path.records.enquiries.map((event) => event.id))));
  return inbox.threads.filter((thread) => thread.turns.some((turn) => turn.messageId && ids.has(turn.messageId)
    && /بكام|السعر|سعرها|التمن|الثمن|price|how much/i.test(turn.words))).length;
};

const latestCampaigns = (cards: Campaign[]) => {
  const latest = new Map<string, { id: string; at: number; period?: Observation }>();
  for (const { id, listingId, releasePlan: plan } of cards) {
    if (!plan) continue;
    const versions = new Set<string>();
    let at = -Infinity;
    for (const entry of plan.entries) {
      const row = entry.approval;
      if (entry.slot.format !== 'REEL' || !row || row === 'STALE' || !('source' in row)
        || row.outcome.status !== 'CONFIRMED' || row.source.listingId !== listingId || !trusted(entry, row, id)) continue;
      versions.add(row.source.version);
      at = Math.max(at, Date.parse(row.outcome.receipt.acceptedAt));
    }
    const prior = latest.get(listingId);
    if (!Number.isFinite(at) || (prior && (prior.at > at || (prior.at === at && prior.id < id)))) continue;
    const period = plan.observations?.filter(({ data, seal }) => seal && versions.has(data.version)
      && metricsSeal(id, data) === seal).sort((a, b) => b.data.updatedAt.localeCompare(a.data.updatedAt))[0]?.data;
    latest.set(listingId, { id, at, period });
  }
  return latest;
};

export const readShootInputs = async (
  api: ReturnType<typeof createApi>, viewer: ViewerAccess, now = new Date(),
): Promise<ShootInputs | null> => {
  // Default field IDs for listing name and creation time are SDK proxies in the installed bundle.
  const fields = [LISTING.field.listedAt, '7af08701-3a2c-5fba-85be-8d03d615b80d', 'c7f367cf-66fc-59e5-9eff-0362644eac22'];
  if (!canPlan(viewer) || !fields.every((field) => viewer.canReadField(LISTING.object, field))) return null;
  const { report, release, inventoryGap } = await monthlyOverview(api, viewer, now);
  if (!report) return null;
  const { gap, mode } = report.worksheet;
  const accepted = release?.accepted;
  const plan = accepted && accepted.target === report.target && accepted.mode === mode
    ? releasePlan(report, accepted.draft, accepted.cohort) : null;
  const goal = {
    ...(plan?.status === 'ready' && { required: plan.actions, heldRate: plan.factors.held }),
    gap, mode, marketing: plan?.marketing ?? null,
    shoots: plan?.status === 'ready' || plan?.status === 'covered' ? plan.actions.shoots : null,
  };
  const listings = await api.readAll<Listing>('listings',
    'id name status createdAt listedAt updatedAt askingPrice { amountMicros currencyCode }', '{ status: { eq: AVAILABLE } }');
  const cards = await api.readWhereIn<Campaign>('marketingCampaigns', 'id listingId releasePlan', 'listingId', listings.map((row) => row.id));
  const latest = latestCampaigns(cards);
  const candidates: ShootListing[] = [];
  for (const listing of listings) {
    if (listing.status !== 'AVAILABLE') continue;
    const { id: listingId, updatedAt } = listing;
    const card = latest.get(listingId);
    let evidence: Results | null = null;
    if (card) {
      const reply = await results(api, viewer, {
        action: 'results', campaignId: card.id, startsOn: card.period?.startsOn, endsOn: card.period?.endsOn,
      }, now);
      if (!reply.ok && reply.reason === 'forbidden') return null;
      if (reply.ok && reply.results.listingId === listingId) evidence = reply.results;
    }
    const since = newestAt(listing, now);
    const price = egpAmount(listing.askingPrice);
    candidates.push({
      listingId, updatedAt, available: true, name: listing.name || '', campaignId: card?.id ?? null, results: evidence,
      price: price && price > 0 && Number.isFinite(price) ? price : null,
      ageDays: since === null ? null : Math.floor((now.getTime() - since) / 86400000),
      priceQuestions: priceQuestions(cards.find((row) => row.id === card?.id), evidence),
      demand: localDemand(inventoryGap ?? null, listingId),
      questions: evidence && !evidence.unknown && evidence.cuts.length
        && !evidence.cuts.some((cut) => cut.gaps.some((gap) => gap.step === 'enquiries'))
        ? summarize(evidence.cuts.flatMap((cut) => cut.paths), 'enquiries').value : null,
    });
  }
  return { goal, candidates };
};
