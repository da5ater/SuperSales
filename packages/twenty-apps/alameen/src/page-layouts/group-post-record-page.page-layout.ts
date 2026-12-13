import { definePageLayout } from 'twenty-sdk/define';

import { GROUP_POST } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.groupPost', 'صفحة بوست الجروب', GROUP_POST.object, [
    [GROUP_POST.field.group, 'الجروب'],
    [GROUP_POST.field.wish, 'الطلب'],
  ]),
);
