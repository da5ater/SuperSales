import { definePageLayout } from 'twenty-sdk/define';

import { POST, POST_B99 } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.post', 'صفحة المنشور', POST.object, [[POST.field.listing, 'العرض'], [POST_B99.media, 'الملفات'], [POST.field.stats, 'الأرقام']]));
