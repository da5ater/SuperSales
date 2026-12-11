import { definePageLayout } from 'twenty-sdk/define';

import { VARIABLE } from 'src/ids';
import { canvasTab, recordPage } from 'src/page-layouts/record-page';
import { CALLS_OF_VARIABLE_VIEW } from 'src/views/calls-of-variable.view';
import { DEALS_OF_VARIABLE_VIEW } from 'src/views/deals-of-variable.view';
import { VARIABLE_FIELDS_VIEW } from 'src/views/variable-fields.view';

const F = VARIABLE.field;
const KEY = 'pageLayout.variable';

// The deals and calls the variable was live on, each a table with its count in the footer. Tables, not
// relation cards: a card of a one-to-many to an object made in the same install fails the install (B8).
export default definePageLayout(
  recordPage(KEY, 'صفحة المتغير', VARIABLE.object, [], {
    fieldsViewId: VARIABLE_FIELDS_VIEW,
    extraTabs: [
      canvasTab(KEY, 'deals', 'الصفقات', 'IconHomeDollar', 150, 'FIELD', {
        configurationType: 'FIELD',
        fieldMetadataId: F.dealVariables,
        fieldDisplayMode: 'TABLE',
        viewId: DEALS_OF_VARIABLE_VIEW,
      }),
      canvasTab(KEY, 'calls', 'المكالمات', 'IconPhoneCall', 160, 'FIELD', {
        configurationType: 'FIELD',
        fieldMetadataId: F.callVariables,
        fieldDisplayMode: 'TABLE',
        viewId: CALLS_OF_VARIABLE_VIEW,
      }),
    ],
  }),
);
