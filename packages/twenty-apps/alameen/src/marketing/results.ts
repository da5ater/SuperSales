import { validate as isUuid } from 'uuid';

import { DEAL, DEAL_PAYMENT, LISTING, OPS_EVENT, PERSON_B64, VIEWING } from 'src/ids';
import { type createApi, guardOn } from 'src/jobs/api';
import { viewingUpdatedAt } from 'src/jobs/buyer-observations';
import { cairoDayKey } from 'src/jobs/monthly-target';
import { STANDARD } from 'src/make-it-ours/state';
import type { Enquiry } from 'src/marketing/enquiry';
import type { ReleaseReceipt } from 'src/marketing/release-contract';
import { type Entry, inboxSeal, metricsSeal, trusted } from 'src/marketing/release-delivery';
import { canPlan } from 'src/marketing/releases';
import type { Cut, Metrics, Observation, Results, ResultsReply, ResultsRequest } from 'src/marketing/results-contract';
import { attribute, readSources } from 'src/marketing/results-evidence';
import type { ViewerAccess } from 'src/roles/viewer';

type Plan = {
  entries: Entry[];
  inbox?: { threads: Enquiry[]; seal: string };
  observations?: { data: Observation; seal: string }[];
};
type Card = {
  listingId: string; updatedAt: string; releaseRevision: number; releasePlan: Plan | null;
  mediaHistory?: { cuts: { id: string; subtitle: string }[] } | null;
};

export const mayReadResults = (viewer: ViewerAccess) => {
  const read = (object: string, ...fields: string[]) => viewer.canRead(object)
    && fields.every((field) => viewer.canReadField(object, field));
  const event = OPS_EVENT.field;
  const payment = DEAL_PAYMENT.field;
  const visit = VIEWING.field;
  const deal = DEAL.field;
  return canPlan(viewer) && read(LISTING.object, LISTING.field.property)
    && read(STANDARD.person.object, STANDARD.person.fields.name, PERSON_B64.mergedInto, '20202020-e01d-4144-9d44-789abcdefabc')
    && read(OPS_EVENT.object, event.eventType, event.actorId, event.listing, event.property, event.person, event.subjectId, event.occurredAt, event.payload)
    && read(VIEWING.object, visit.listing, visit.property, visit.buyer, visit.status, visit.startsAt, viewingUpdatedAt)
    && read(DEAL.object, deal.listing, deal.property, deal.buyer, deal.agreedAt, deal.stage, deal.partnerTermsHistory)
    && read(DEAL_PAYMENT.object, payment.deal, payment.purpose, payment.paidAt, payment.amount, payment.receiptHistory);
};

const validDate = (day: string) => typeof day === 'string' && /^20\d\d-\d\d-\d\d$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

const validMetrics = (metrics: Metrics) => {
  if (!metrics || typeof metrics.source !== 'string' || !metrics.source.trim()
      || metrics.source.length > 160 || metrics.source.includes('\0')) return false;
  const entries = Object.entries(metrics).filter(([key]) => key !== 'source');
  return entries.length > 0 && entries.every(([key, value]) => typeof value === 'number' && value >= 0
    && (key === 'retention' ? value <= 100 : ['views', 'watchSeconds', 'engagements'].includes(key) && Number.isSafeInteger(value)));
};

const invalid = { ok: false, reason: 'invalid' } as const;
const conflict = { ok: false, reason: 'conflict' } as const;

export const results = async (
  api: ReturnType<typeof createApi>, viewer: ViewerAccess, request: ResultsRequest, now = new Date(),
): Promise<ResultsReply> => {
  if (!mayReadResults(viewer)) return { ok: false, reason: 'forbidden' };
  const { campaignId, action } = request;
  if (!isUuid(campaignId) || (action !== 'results' && action !== 'metrics')) return invalid;
  try {
    const [card] = await api.readWhereIn<Card>('marketingCampaigns', 'listingId updatedAt releaseRevision releasePlan mediaHistory', 'id', [campaignId]);
    if (!card?.listingId) return { ok: false, reason: 'unavailable' };
    const { listingId, releaseRevision: revision } = card;
    const [listing] = await api.readWhereIn<{ propertyId: string }>('listings', 'id propertyId', 'id', [listingId]);
    if (!listing?.propertyId) return { ok: false, reason: 'unavailable' };
    const plan = card.releasePlan ?? { entries: [] };
    const receipts: ReleaseReceipt[] = [];
    const photos = new Map<string, string>();
    let unknown = 0;
    for (const item of plan.entries) {
      const approval = item.approval;
      if (!approval || approval === 'STALE' || !('source' in approval) || approval.outcome.status !== 'CONFIRMED') continue;
      if (!trusted(item, approval, campaignId) || approval.source.listingId !== listingId) {
        unknown++;
        continue;
      }
      if (item.slot.format !== 'REEL') {
        photos.set(approval.source.version, approval.outcome.receipt.id);
        continue;
      }
      const receipt = { ...approval.source, ...approval.outcome.receipt };
      if (!cairoDayKey(receipt.acceptedAt) || receipts.some((row) => row.version === receipt.version)) {
        unknown++;
        continue;
      }
      receipts.push(receipt);
    }
    receipts.sort((a, b) => Date.parse(a.acceptedAt) - Date.parse(b.acceptedAt));
    const updatedAt = now.toISOString();
    const today = cairoDayKey(updatedAt) ?? '';
    const startsOn = request.startsOn ?? cairoDayKey(receipts[0]?.acceptedAt) ?? today;
    if (!validDate(startsOn)) return invalid;
    const endsOn = request.endsOn ?? new Date(Date.parse(startsOn) + 29 * 86400000).toISOString().slice(0, 10);
    if (!validDate(endsOn) || endsOn < startsOn) return invalid;
    const observations = plan.observations ?? [];
    const matches = (row: Observation, version: string) => row.version === version && row.startsOn === startsOn && row.endsOn === endsOn;
    if (action === 'metrics') {
      const { metrics, version } = request;
      const receipt = receipts.find((row) => row.version === version);
      if (revision !== request.revision || !receipt) return conflict;
      if (metrics !== null && (!validMetrics(metrics) || startsOn > today || Date.parse(receipt.acceptedAt) > now.getTime()
        || (cairoDayKey(receipt.acceptedAt) ?? '') > endsOn)) return invalid;
      plan.observations = observations.filter(({ data }) => !matches(data, version));
      if (metrics !== null) {
        const data = { metrics, version, startsOn, endsOn, updatedAt };
        const seal = metricsSeal(campaignId, data);
        if (!seal) return conflict;
        plan.observations.push({ data, seal });
      }
    }
    const groups = new Map<string, Cut>();
    for (const receipt of receipts) {
      const { cutId, version } = receipt;
      const cut: Cut = groups.get(cutId) ?? { cutId, posts: [], paths: [], gaps: [] };
      const saved = plan.observations?.find(({ data }) => matches(data, version));
      const observation = saved?.seal && metricsSeal(campaignId, saved.data) === saved.seal ? saved.data : undefined;
      const subtitle = card.mediaHistory?.cuts?.find((item) => item.id === cutId)?.subtitle;
      if (typeof subtitle === 'string') cut.subtitle = subtitle;
      cut.posts.push({ receipt, observation });
      groups.set(cutId, cut);
    }
    const report: Results = {
      startsOn, endsOn, updatedAt, revision, listingId, unknown, immature: today <= endsOn, cuts: [...groups.values()],
    };
    const inbox = plan.inbox;
    if (!inbox?.seal || inbox.seal !== inboxSeal(campaignId, inbox.threads)) {
      if (report.cuts.length) report.unknown++;
    } else if (inbox.threads.length) {
      const threads = inbox.threads.filter(({ receipt }) => photos.get(receipt.version) !== receipt.id);
      if (threads.length) attribute(report, threads, listing.propertyId, await readSources(api, threads, listingId));
    }
    for (const cut of report.cuts) {
      for (const { receipt } of cut.posts) {
        if (!cut.paths.some((path) => path.version === receipt.version)) cut.gaps.push({ step: 'enquiries', id: receipt.id });
      }
    }
    if (action === 'metrics') {
      const value = { releasePlan: plan, releaseRevision: revision + 1 };
      const guard = `listingId: { eq: "${listingId}" } releaseRevision: { eq: ${revision} } ${guardOn(card.updatedAt)}`;
      if (!await api.updateByValue('MarketingCampaign', 'MarketingCampaigns', [{ id: campaignId, value }], (data) => data, guard)) return conflict;
      report.revision++;
    }
    return { ok: true, results: report };
  } catch {
    return { ok: false, reason: 'failed' };
  }
};
