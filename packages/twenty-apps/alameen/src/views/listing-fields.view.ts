import { defineView } from 'twenty-sdk/define';

import { LISTING, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = LISTING.field;
export const LISTING_FIELDS_VIEW = uid('view.listing.fields');

// The البيانات widget on the Listing page: sale or rent first, since it decides what the prices mean,
// then the prices, the terms, the signed fee paper and freshness.
export default defineView(
  fieldsView(LISTING_FIELDS_VIEW, 'بيانات العرض', LISTING.object, [
    F.dealType,
    F.status,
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
    F.listedAt,
    F.bumpFrequency,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
