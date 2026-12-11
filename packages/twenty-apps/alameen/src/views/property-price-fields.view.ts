import { defineView } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = PROPERTY.field;
export const PROPERTY_PRICE_FIELDS_VIEW = uid('view.property.fields.price');

// The السعر tab on the Property page: where it stands in the market and what we think it is worth. Our own
// asking prices sit on the Listing, shown in the same tab as the عروضنا card.
export default defineView(
  fieldsView(PROPERTY_PRICE_FIELDS_VIEW, 'سعر العقار', PROPERTY.object, [
    F.marketStatus,
    F.marketEstimate,
    F.ourEstimate,
    F.ourEstimateAt,
    F.monthlyRent,
  ]),
);
