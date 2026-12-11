import { definePageLayout } from 'twenty-sdk/define';

import { CALL_VARIABLE } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.callVariable', 'صفحة متغير المكالمة', CALL_VARIABLE.object, [
    [CALL_VARIABLE.field.call, 'المكالمة'],
    [CALL_VARIABLE.field.variable, 'المتغير'],
  ]),
);
