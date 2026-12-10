import { definePageLayout } from 'twenty-sdk/define';

import { DEAL } from 'src/ids';
import { canvasTab, recordPage } from 'src/page-layouts/record-page';
import { DEAL_FIELDS_VIEW } from 'src/views/deal-fields.view';
import { PAYMENTS_OF_DEAL_VIEW } from 'src/views/deal-payments-of-deal.view';

const F = DEAL.field;
const KEY = 'pageLayout.deal';

// The الدفعات tab: the deal's payments as a table (a FIELD widget in TABLE mode), where Add New makes a
// payment of this deal.
export default definePageLayout(
  recordPage(
    KEY,
    'صفحة الصفقة',
    DEAL.object,
    [
      [F.property, 'العقار'],
      [F.listing, 'العرض'],
      [F.buyer, 'المشتري'],
      [F.seller, 'البايع'],
      [F.realtor, 'الوسيط'],
      [F.partnerOffice, 'المكتب الشريك'],
    ],
    {
      fieldsViewId: DEAL_FIELDS_VIEW,
      extraTabs: [
        canvasTab(KEY, 'payments', 'الدفعات', 'IconCash', 150, 'FIELD', {
          configurationType: 'FIELD',
          fieldMetadataId: F.payments,
          fieldDisplayMode: 'TABLE',
          viewId: PAYMENTS_OF_DEAL_VIEW,
        }),
      ],
    },
  ),
);
