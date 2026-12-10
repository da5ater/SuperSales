import { definePageLayout } from 'twenty-sdk/define';

import { POST } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.post', 'صفحة المنشور', POST.object, [[POST.field.listing, 'العرض'], [POST.field.stats, 'الأرقام']]));
