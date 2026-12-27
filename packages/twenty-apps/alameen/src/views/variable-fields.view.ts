import { defineView } from 'twenty-sdk/define';

import { uid, VARIABLE } from 'src/ids';
import { groupedFieldsView } from 'src/views/fields';

const F = VARIABLE.field;
export const VARIABLE_FIELDS_VIEW = uid('view.variable.fields');

// The Variable page's fields: where the test stands, the two rules written before it started, then its log.
export default defineView(
  groupedFieldsView(VARIABLE_FIELDS_VIEW, 'بيانات المتغير', VARIABLE.object, [
    ['test', 'التجربة', [F.status, F.checkAfter, F.keepRule, F.dropRule, F.testLog, F.scriptDraft, F.scriptRevision]],
    ['record', 'السجل', [F.createdAt, F.createdBy, F.updatedAt, F.updatedBy]],
  ]),
);
