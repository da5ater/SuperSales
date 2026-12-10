import { definePageLayout } from 'twenty-sdk/define';

import { LISTING_SEEN } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.listingSeen', 'صفحة المشاهدة', LISTING_SEEN.object, []));
