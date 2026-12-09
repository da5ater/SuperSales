import { defineView } from 'twenty-sdk/define';

import { uid, WISH } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = WISH.field;
export const WISH_FIELDS_VIEW = uid('view.wish.fields');

// The البيانات widget on the Wish page: what decides a match first (status, deal, type, budget, payment).
export default defineView(
  fieldsView(WISH_FIELDS_VIEW, 'بيانات الطلب', WISH.object, [
    F.status,
    F.dealType,
    F.propertyTypes,
    F.budgetMin,
    F.budgetMax,
    F.paymentMode,
    F.downPaymentMax,
    F.installmentYearsMin,
    F.moveInBy,
    F.notes,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
