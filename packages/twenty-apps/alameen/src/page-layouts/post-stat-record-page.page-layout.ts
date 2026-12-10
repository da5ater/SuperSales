import { definePageLayout } from 'twenty-sdk/define';

import { POST_STAT } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.postStat', 'صفحة الإحصائية', POST_STAT.object, [[POST_STAT.field.post, 'المنشور']]));
