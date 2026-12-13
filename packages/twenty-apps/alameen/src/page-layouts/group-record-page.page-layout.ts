import { definePageLayout } from 'twenty-sdk/define';

import { GROUP } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.group', 'صفحة الجروب', GROUP.object, [[GROUP.field.posts, 'البوستات']]));
