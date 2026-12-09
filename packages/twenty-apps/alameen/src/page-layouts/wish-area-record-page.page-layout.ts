import { definePageLayout } from 'twenty-sdk/define';

import { WISH_AREA } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.wishArea', 'صفحة منطقة الطلب', WISH_AREA.object, [
    [WISH_AREA.field.wish, 'الطلب'],
    [WISH_AREA.field.area, 'المنطقة'],
  ]),
);
