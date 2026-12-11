import { definePageLayout } from 'twenty-sdk/define';

import { CALL, CALL_B12 } from 'src/ids';
import { canvasTab, recordPage } from 'src/page-layouts/record-page';
import { CALL_FIELDS_VIEW } from 'src/views/call-fields.view';
import { VARIABLES_OF_CALL_VIEW } from 'src/views/variables-of-call.view';

const KEY = 'pageLayout.call';

// The المتغيرات tab: the variables live on this call as a table, where Add New makes a row of this call (B12).
export default definePageLayout(
  recordPage(KEY, 'صفحة المكالمة', CALL.object, [[CALL.field.person, 'العميل']], {
    fieldsViewId: CALL_FIELDS_VIEW,
    extraTabs: [
      canvasTab(KEY, 'variables', 'المتغيرات', 'IconFlask', 150, 'FIELD', {
        configurationType: 'FIELD',
        fieldMetadataId: CALL_B12.variables,
        fieldDisplayMode: 'TABLE',
        viewId: VARIABLES_OF_CALL_VIEW,
      }),
    ],
  }),
);
