import { defineView } from 'twenty-sdk/define';

import { DEAL_PAYMENT, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = DEAL_PAYMENT.field;
export const DEAL_PAYMENT_FIELDS_VIEW = uid('view.dealPayment.fields');

export default defineView(
  fieldsView(DEAL_PAYMENT_FIELDS_VIEW, 'بيانات الدفعة', DEAL_PAYMENT.object, [
    F.purpose,
    F.amount,
    F.paidAt,
    F.method,
    F.notes,
    F.receiptHistory,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
