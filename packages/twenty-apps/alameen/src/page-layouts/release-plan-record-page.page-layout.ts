import { definePageLayout } from 'twenty-sdk/define';

import { RELEASE_PLAN } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.releasePlan', 'خطة النشر', RELEASE_PLAN.object, []));
