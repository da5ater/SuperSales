import { definePageLayout } from 'twenty-sdk/define';

import { VIEWING } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';
import { VIEWING_FIELDS_VIEW } from 'src/views/viewing-fields.view';

const F = VIEWING.field;

export default definePageLayout(
  recordPage(
    'pageLayout.viewing',
    'صفحة المعاينة',
    VIEWING.object,
    [
      [F.buyer, 'المشتري'],
      [F.property, 'العقار'],
      [F.listing, 'العرض'],
      [F.realtor, 'الوسيط'],
      [F.feeCall, 'مكالمة العمولة'],
    ],
    { fieldsViewId: VIEWING_FIELDS_VIEW },
  ),
);
