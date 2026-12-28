import { cairoDayKey } from 'src/jobs/monthly-target';
import type { AudienceEvidence, Replay, ShootCut, ShootTest } from 'src/marketing/shoot-contract';
export type { AudienceEvidence, Replay, ShootCut, ShootTest } from 'src/marketing/shoot-contract';
import { type Results, summarize } from 'src/marketing/results-contract';

export type ShootCandidate = {
  listingId: string; available: boolean; ageDays: number | null;
  demand: number | null; questions: number | null; results?: Results | null;
};
const posts = (results: Results) => results.cuts.flatMap((cut) => cut.posts.map(({ receipt, observation }) => {
  const { version, channel, account, cutId, campaignId, listingId } = receipt;
  const paths = cut.paths.filter((path) => path.version === version && path.credit === 'direct');
  const posted = cairoDayKey(receipt.acceptedAt);
  const observed = observation && observation.version === version && observation.startsOn === results.startsOn
    && observation.endsOn === results.endsOn && observation.metrics.source.trim() ? observation : undefined;
  // A repeat event cannot qualify two threads. Count separate conversations with separate evidence.
  const events = new Set<string>();
  const qualified = new Set<string>();
  for (const path of paths) {
    const event = path.records.qualified[0];
    if (event && !events.has(event.id)) {
      events.add(event.id);
      qualified.add(path.conversationId);
    }
  }
  const summary: ShootCut = {
    inferred: paths.some((path) => path.records.qualified.some((event) => event.inferred)),
    version, cutId, channel, account, views: observed?.metrics.views ?? null,
    qualified: qualified.size, held: summarize(paths, 'held').value, closed: summarize(paths, 'closed').value,
  };
  const incomplete = !observed || !posted || posted < results.startsOn || posted > results.endsOn
    || (cairoDayKey(observed.updatedAt) ?? '') <= results.endsOn
    || cut.gaps.some(({ step }) => step !== 'closed' && step !== 'commission')
    || listingId !== results.listingId || cutId !== cut.cutId;
  return { summary, campaignId, incomplete, asset: receipt.sha256 };
}));

type Post = ReturnType<typeof posts>[number];
const comparable = (a: Post, b: Post) => a.campaignId === b.campaignId && a.summary.cutId !== b.summary.cutId
  && a.summary.channel === b.summary.channel && a.summary.account === b.summary.account;

type Priority = { score: number; focus: 'held' | 'qualified' | 'collect'; best?: ShootCut; other?: ShootCut; uncertain: boolean };
export const rankShoots = <T extends ShootCandidate>(candidates: T[], gap: number | null, heldRate = 1): (T & Priority)[] => {
  if (gap !== null && gap <= 0) return [];
  return candidates.filter((row) => row.available).map((row): T & Priority => {
    const { results, ageDays, demand, questions } = row;
    const history = results?.listingId === row.listingId ? posts(results) : [];
    history.sort(({ summary: a }, { summary: b }) => b.held - a.held || b.qualified - a.qualified || a.version.localeCompare(b.version));
    const complete = history.filter((item) => !item.incomplete);
    const leader = complete.find((item) => complete.some((peer) => comparable(item, peer))) ?? complete[0] ?? history[0];
    const best = leader?.summary;
    const other = leader && complete.find((peer) => comparable(leader, peer))?.summary;
    const thin = !leader || leader.incomplete || results?.immature || !!results?.unknown;
    const stalled = !thin && (ageDays ?? 0) >= 30 && (best?.views ?? 0) >= 1000 && !best?.held;
    const demandPoints = Math.min(10, demand ?? 0) + Math.min(5, questions ?? 0);
    // Compare visits against the accepted plan's conversion assumption when available.
    const drop = best && best.qualified * heldRate > best.held;
    const score = demandPoints + (thin ? 0 : (other && best?.qualified ? 20 : 0) + (stalled ? 10 : 0) + (drop ? 5 : 0));
    return {
      ...row, score, best, other, focus: thin ? 'collect' : drop ? 'held' : 'qualified',
      uncertain: !!thin || !!best?.inferred || !!other?.inferred || !other || gap === null || demand === null || questions === null || ageDays === null,
    };
  }).sort((a, b) => b.score - a.score || a.listingId.localeCompare(b.listingId));
};

export const replayShoot = (results: Results, test: ShootTest, evidence?: AudienceEvidence): Replay => {
  const rows = posts(results);
  const a = rows.find(({ summary }) => summary.version === evidence?.controlVersion);
  const b = rows.find(({ summary }) => summary.version === evidence?.variantVersion);
  const control = a?.summary;
  const variant = b?.summary;
  const uncertain = (reason: string): Replay => ({ verdict: 'inconclusive', reason, control, variant });
  if (results.immature) return uncertain('استنى لحد ما فترة المتابعة تخلص.');
  if (results.startsOn !== test.startsOn || results.endsOn !== test.endsOn) return uncertain('راجع فترة المتابعة المتفق عليها.');
  if (!evidence || typeof evidence.source !== 'string' || !evidence.source.trim()) return uncertain('سجّل مصدر وعدد المشاهدين المؤهلين لكل نسخة. المشاهدات مش عدد أشخاص.');
  if (!a || !b || !control || !variant || !comparable(a, b) || typeof test.audience !== 'string' || !test.audience.trim()
    || typeof test.account !== 'string' || !test.account.trim()
    || test.format !== 'REEL' || control.channel !== test.channel || control.account !== test.account) {
    return uncertain('راجع النسختين والجمهور ونوع المحتوى والحساب والقناة.');
  }
  if (!evidence.matched || !a.asset || !b.asset || a.asset === b.asset || control.inferred || variant.inferred)
    return uncertain('أكّد تطابق الجمهور وتغيير الافتتاحية بس واربط التأهيل بالعرض مباشرة.');
  if (results.unknown || a.incomplete || b.incomplete) return uncertain('كمّل مصادر النتائج والمحادثات والمعاينات للنسختين.');
  const { controlEligible, variantEligible } = evidence;
  const enough = (cut: ShootCut, count: number) => Number.isSafeInteger(count) && count >= test.minimum
    && count >= cut.qualified && (cut.views === null || count <= cut.views);
  if (!Number.isSafeInteger(test.minimum) || test.minimum < 1 || !enough(control, controlEligible) || !enough(variant, variantEligible)) {
    return uncertain('راجع عدد المؤهلين والحد الأدنى لكل نسخة.');
  }
  const controlRate = control.qualified / controlEligible;
  const variantRate = variant.qualified / variantEligible;
  const rates = { control, variant, controlRate, variantRate, controlEligible, variantEligible };
  if (variant.held / variantEligible < control.held / controlEligible) {
    return { ...rates, verdict: 'stop', reason: 'المعاينات الفعلية لكل مشاهد مؤهل قلت.' };
  }
  if (variantRate === controlRate) return { ...rates, verdict: 'inconclusive', reason: 'نفس معدل المحادثات المؤهلة للنسختين.' };
  return variantRate > controlRate
    ? { ...rates, verdict: 'improve', reason: 'معدل المحادثات المؤهلة زاد من غير تراجع في معدل المعاينات. ده مش إثبات للسبب.' }
    : { ...rates, verdict: 'stop', reason: 'معدل المحادثات المؤهلة قل.' };
};
