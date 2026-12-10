import { definePageLayout } from 'twenty-sdk/define';

import { OPS_EVENT } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.opsEvent', 'صفحة الحدث', OPS_EVENT.object, [
    [OPS_EVENT.field.person, 'الشخص'],
    [OPS_EVENT.field.listing, 'العرض'],
    [OPS_EVENT.field.property, 'العقار'],
  ]),
);
