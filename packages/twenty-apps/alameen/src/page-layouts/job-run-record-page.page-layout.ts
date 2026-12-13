import { definePageLayout } from 'twenty-sdk/define';

import { JOB_RUN } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.jobRun', 'صفحة التشغيلة', JOB_RUN.object, []));
