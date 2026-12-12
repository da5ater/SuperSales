import { definePageLayout } from 'twenty-sdk/define';

import { DEAL, DEAL_B12, DEAL_B67 } from 'src/ids';
import { canvasTab, recordPage } from 'src/page-layouts/record-page';
import { DEAL_FIELDS_VIEW } from 'src/views/deal-fields.view';
import { PAYMENTS_OF_DEAL_VIEW } from 'src/views/deal-payments-of-deal.view';
import { VARIABLES_OF_DEAL_VIEW } from 'src/views/variables-of-deal.view';

const F = DEAL.field;
const KEY = 'pageLayout.deal';

// The الدفعات tab: the deal's payments as a table (a FIELD widget in TABLE mode), where Add New makes a
// payment of this deal. The المتغيرات tab the same for the variables live on it (B12).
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
      [DEAL_B67.referrer, 'جت عن طريق'],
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
        canvasTab(KEY, 'variables', 'المتغيرات', 'IconFlask', 160, 'FIELD', {
          configurationType: 'FIELD',
          fieldMetadataId: DEAL_B12.variables,
          fieldDisplayMode: 'TABLE',
          viewId: VARIABLES_OF_DEAL_VIEW,
        }),
      ],
    },
  ),
);
