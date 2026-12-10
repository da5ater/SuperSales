import { definePageLayout } from 'twenty-sdk/define';

import { DECISION_MARK } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.decisionMark', 'صفحة القرار المؤجل', DECISION_MARK.object, []));
