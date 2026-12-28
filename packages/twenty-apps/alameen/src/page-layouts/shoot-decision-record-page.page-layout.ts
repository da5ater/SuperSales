import { definePageLayout } from 'twenty-sdk/define';

import { SHOOT_DECISION } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.shootDecision', 'قرار التصوير', SHOOT_DECISION.object, []));
