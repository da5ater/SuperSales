import { definePageLayout } from 'twenty-sdk/define';

import { CALL } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';
import { CALL_FIELDS_VIEW } from 'src/views/call-fields.view';

export default definePageLayout(
  recordPage('pageLayout.call', 'صفحة المكالمة', CALL.object, [[CALL.field.person, 'العميل']], { fieldsViewId: CALL_FIELDS_VIEW }),
);
