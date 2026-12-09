import { definePageLayout } from 'twenty-sdk/define';

import { MATCH } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.match', 'صفحة المطابقة', MATCH.object, [
    [MATCH.field.buyer, 'المشتري'],
    [MATCH.field.wish, 'الطلب'],
    [MATCH.field.listing, 'العرض'],
    [MATCH.field.sighting, 'الظهور'],
  ]),
);
