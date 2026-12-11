import { definePageLayout } from 'twenty-sdk/define';

import { DEAL_VARIABLE } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.dealVariable', 'صفحة متغير الصفقة', DEAL_VARIABLE.object, [
    [DEAL_VARIABLE.field.deal, 'الصفقة'],
    [DEAL_VARIABLE.field.variable, 'المتغير'],
  ]),
);
