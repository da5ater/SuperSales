import { correction, receipt } from 'src/decisions/reminders';
import { type Api } from 'src/command-center/contract';
import { MODULES } from 'src/command-center/registry';
import { maySeeType } from 'src/decisions/gate';
import { readQueueInputs } from 'src/decisions/io';
import { buildQueue, decisionKey, isHidden, type Mark, type Source } from 'src/decisions/queue';
import { DECISION_MARK } from 'src/ids';
import { cairoDay } from 'src/jobs/monthly-target';
import { type ViewerAccess } from 'src/roles/viewer';

type Customer = {
  buyerStage: string | null;
  sellerStage: string | null;
  lostReason: string | null;
  followUpAt: string | null;
  bookedAt: string | null;
};

export const callsReason = (person: Customer, now: Date) => {
  if (person.lostReason === 'SPAM') return 'فلتر المكالمات بيستبعد الإزعاج';
  if (person.buyerStage === 'LOST') return 'فلتر المكالمات بيستبعد المشتري اللي ضاع';
  if (person.sellerStage === 'LOST') return 'فلتر المكالمات بيستبعد البائع اللي ضاع';
  const { start, end } = cairoDay(now);
  const due = person.followUpAt && Date.parse(person.followUpAt) < Date.parse(end);
  const booked = person.bookedAt && Date.parse(person.bookedAt) >= Date.parse(start) && Date.parse(person.bookedAt) < Date.parse(end);
  if (due && booked) return 'متابعة مستحقة ومعاد النهارده';
  if (due) return 'متابعة مستحقة';
  if (booked) return 'معاد النهارده';
  return person.followUpAt ? 'المتابعة لسه مجاش وقتها ومفيش معاد النهارده' : 'مفيش متابعة مستحقة ولا معاد مكالمة النهارده';
};

export const buyerDecisions = (sources: Source[], marks: Mark[], now: Date, id: string, matchIds: Set<string>, viewingIds: Set<string>) => {
  const queue = buildQueue(sources, marks, now);
  const seen = new Set<string>();
  return sources.flatMap(({ module, type, spec, items }) => items.flatMap((item) => {
    const related = (item.open.subject === 'person' && item.open.id === id)
      || (item.open.subject === 'match' && matchIds.has(item.open.id))
      || (item.open.subject === 'viewing' && viewingIds.has(item.open.id));
    if (!related) return [];
    const key = decisionKey(module, type, item.recordId);
    if (seen.has(key)) return [];
    seen.add(key);
    const mark = marks.find((m) => m.name === key);
    if (mark && isHidden({ key, version: item.version, latestExchangeAt: item.latestExchangeAt }, mark, now)) {
      if (receipt(mark.version)?.note === correction) return [{ label: spec.label, reason: correction, until: null }];
      return [{ label: spec.label, reason: mark.action === 'SNOOZED' ? 'متأجل لحد' : 'اتخطّيته لحد ما يتغيّر', until: mark.action === 'SNOOZED' ? mark.until : null }];
    }
    const visible = queue.items.some((entry) => entry.key === key);
    return [{ label: spec.label, reason: visible ? 'ظاهر في القرارات' : 'بعد أول قرارات معروضة', until: null }];
  }));
};

export const readBuyerToday = async (api: Api, viewer: ViewerAccess, id: string, matchIds: Set<string>, viewingIds: Set<string> | null, now: Date) => {
  if (!viewer.canRead(DECISION_MARK.object)) return { restricted: true, decisions: [] };
  const { sources, marks } = await readQueueInputs(api, MODULES, viewer, now);
  const restricted = !viewingIds || MODULES.some((module) => module.id === 'crm' && Object.values(module.decisions).some((spec) => !maySeeType(viewer, spec)));
  return { restricted, decisions: buyerDecisions(sources, marks, now, id, matchIds, viewingIds ?? new Set()) };
};
