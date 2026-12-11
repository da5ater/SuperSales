import { definePageLayout } from 'twenty-sdk/define';

import { DEAL_PAYMENT } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';
import { DEAL_PAYMENT_FIELDS_VIEW } from 'src/views/deal-payment-fields.view';

export default definePageLayout(
  recordPage('pageLayout.dealPayment', 'صفحة الدفعة', DEAL_PAYMENT.object, [[DEAL_PAYMENT.field.deal, 'الصفقة']], {
    fieldsViewId: DEAL_PAYMENT_FIELDS_VIEW,
  }),
);
