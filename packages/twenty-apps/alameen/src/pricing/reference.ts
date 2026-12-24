import { AREA, DEAL, LISTING, PROPERTY, SIGHTING } from 'src/ids';
import { egpAmount, type Money } from 'src/jobs/api';
import { askingGap } from 'src/jobs/market';
import { explainAudit, type AuditedArea } from 'src/jobs/price-audit';
import { allowed, type Api, type Sources } from 'src/pricing/read';
import { type ViewerAccess } from 'src/roles/viewer';

type Activity = {
  happensAt: string;
  workspaceMember: { name: { firstName: string; lastName: string } | null } | null;
  properties: { diff?: { medianPricePerM2?: { before?: Money; after?: Money }; priceAudit?: unknown } } | null;
};

export const priceEdit = (activities: Activity[], value: number | null) => {
  const change = activities.filter((item) => item.properties?.diff?.medianPricePerM2)
    .sort((a, b) => Date.parse(b.happensAt) - Date.parse(a.happensAt))[0];
  const diff = change?.properties?.diff;
  const money = diff?.medianPricePerM2;
  if (!money || money.after === undefined || egpAmount(money.after) !== value || diff?.priceAudit) return null;
  const name = change.workspaceMember?.name;
  return { at: change.happensAt, before: egpAmount(money.before ?? null), writer: [name?.firstName, name?.lastName].filter(Boolean).join(' ') };
};

export const inReviewQueue = (gap: number | null, status: string) =>
  gap !== null && gap >= 20.1 && status !== 'SOLD' && status !== 'WITHDRAWN';

export const readReference = async (api: Api, viewer: ViewerAccess, data: Sources) => {
  const { area, listing, home } = data;
  if (!area || !home || listing.dealType !== 'SALE' || !viewer.canReadField(AREA.object, AREA.field.medianPricePerM2)
    || !viewer.canReadField(LISTING.object, LISTING.field.askingGapPercent)
    || !viewer.canReadField(PROPERTY.object, PROPERTY.field.marketEstimate)) return null;
  const auditAllowed = viewer.canReadField(AREA.object, AREA.field.priceAudit)
    && viewer.canRead(SIGHTING.object) && viewer.canRead(DEAL.object)
    && viewer.canReadField(SIGHTING.object, SIGHTING.field.price) && viewer.canReadField(DEAL.object, DEAL.field.soldPrice);
  const [areas, listings] = await Promise.all([
    allowed(viewer, AREA.object, () => api.readWhereIn<AuditedArea>('areas',
      'medianPricePerM2 { amountMicros currencyCode }' + (auditAllowed ? ' priceAudit' : ''), 'id', [area.id])),
    allowed(viewer, LISTING.object, () => api.readWhereIn<{ askingGapPercent: number | null }>('listings', 'askingGapPercent', 'id', [listing.id])),
  ]);
  if (!areas?.[0] || !listings?.[0]) return null;
  const value = egpAmount(areas[0].medianPricePerM2);
  const audit = auditAllowed ? explainAudit(areas[0].priceAudit, value) : null;
  const activities = auditAllowed ? await allowed(viewer, AREA.object, () =>
    api.readWhereIn<Activity>('timelineActivities', 'happensAt properties workspaceMember { name { firstName lastName } }', 'targetAreaId', [area.id],
      audit ? `happensAt: { gte: ${JSON.stringify(audit.at)} }` : '')) : [];
  const storedGap = listings[0].askingGapPercent;
  const total = value && home.sizeM2 && home.sizeM2 > 0 ? Math.round(value * home.sizeM2) : null;
  const gap = askingGap(egpAmount(listing.askingPrice), total);
  const edit = priceEdit(activities ?? [], value);
  const newerEdit = edit && (!audit || Date.parse(edit.at) > Date.parse(audit.at)) ? edit : null;
  return { value, total, gap, storedGap, queued: inReviewQueue(storedGap, listing.status), audit, edit: newerEdit, auditAllowed };
};

export type Reference = NonNullable<Awaited<ReturnType<typeof readReference>>>;
