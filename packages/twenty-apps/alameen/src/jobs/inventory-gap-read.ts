import { AREA, DEAL, LISTING, PERSON, PERSON_B60, PROPERTY, WISH, WISH_AREA } from 'src/ids';
import { type createApi, isPermissionDenied } from 'src/jobs/api';
import { inventoryGap, type RequestRow, type SaleRow, type StockRow } from 'src/jobs/inventory-gap';
import { LISTING_FIELDS, WISH_FIELDS } from 'src/jobs/match-run';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';

const canCompare = (viewer: ViewerAccess) => {
  const readable = (object: string, ...fields: string[]) =>
    viewer.canRead(object) && fields.every((field) => viewer.canReadField(object, field));
  const w = WISH.field;
  const l = LISTING.field;
  const d = DEAL.field;
  return readable(AREA.object, AREA.field.name)
    && readable(STANDARD.person.object, STANDARD.person.fields.name, PERSON.buyerStage, PERSON_B60.downPaymentAffordable, PERSON_B60.installmentYearsNeeded)
    && readable(WISH_AREA.object, WISH_AREA.field.area, WISH_AREA.field.wish)
    && readable(WISH.object, w.status, w.dealType, w.propertyTypes, w.budgetMin, w.budgetMax, w.paymentMode,
      w.downPaymentMax, w.installmentYearsMin, w.buyer, w.wishAreas, w.moveInBy)
    && readable(PROPERTY.object, PROPERTY.field.propertyType, PROPERTY.field.area, PROPERTY.field.sizeM2)
    && readable(LISTING.object, l.name, l.status, l.dealType, l.askingPrice, l.downPaymentPercent, l.installmentYears, l.owner, l.property, l.lastConfirmedAt)
    && readable(DEAL.object, d.stage, d.dealType, d.agreedAt, d.property, d.soldPrice);
};

export const readInventoryGap = async (api: Pick<ReturnType<typeof createApi>, 'readAll'>, viewer: ViewerAccess, now: Date, gap: number | null) => {
  if (!canCompare(viewer)) return null;
  try {
    const [areas, wishes, listings, sales] = await Promise.all([
      api.readAll<{ id: string; name: string }>('areas', 'id name'),
      api.readAll<RequestRow>('wishes', WISH_FIELDS + ' moveInBy', '{ status: { eq: ACTIVE } }'),
      api.readAll<StockRow>('listings', LISTING_FIELDS + ' propertyId lastConfirmedAt', '{ status: { in: [AVAILABLE, UNCONFIRMED] } }'),
      api.readAll<SaleRow>('deals', 'id stage dealType agreedAt soldPrice { amountMicros currencyCode } propertyId property { areaId propertyType }',
        '{ stage: { eq: CLOSED } }'),
    ]);
    return inventoryGap({ areas, wishes, listings, sales }, now, gap);
  } catch (error) {
    if (isPermissionDenied(error)) return null;
    throw error;
  }
};
