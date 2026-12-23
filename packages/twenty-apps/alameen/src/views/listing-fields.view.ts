import { defineView } from 'twenty-sdk/define';

import { LISTING, LISTING_B9, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = LISTING.field;
export const LISTING_FIELDS_VIEW = uid('view.listing.fields');

// The البيانات widget on the Listing page: sale or rent first, since it decides what the prices mean,
// status, Vivia readiness, then the prices, the terms, the signed fee paper, freshness, and the موثّق badge with
// its visit (#114; the papers part is on the property).
const view = fieldsView(LISTING_FIELDS_VIEW, 'بيانات العرض', LISTING.object, [
  F.dealType,
  F.status,
  LISTING_B9.viviaReady,
  LISTING_B9.viviaProgress,
  LISTING_B9.viviaMissing,
  LISTING_B9.viviaCheckedAt,
  F.askingPrice,
  F.askingGapPercent,
  F.bottomPrice,
  F.netPriceToSeller,
  F.negotiable,
  F.priceDropPlan,
  F.downPaymentPercent,
  F.installmentYears,
  F.feePaperSignedAt,
  F.lastConfirmedAt,
  F.trustedUntil,
  F.visitedAt,
  F.visitPhoto,
  F.visitApprovedAt,
  F.visitApprovedFor,
  F.listedAt,
  F.bumpFrequency,
  F.createdAt,
  F.createdBy,
  F.updatedAt,
  F.updatedBy,
]);

export default defineView({
  ...view,
  fields: view.fields.map((column) => ({
    ...column, isVisible: column.fieldMetadataUniversalIdentifier !== F.askingGapPercent,
  })),
});
