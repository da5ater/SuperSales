import { defineView } from 'twenty-sdk/define';

import { uid, VIEWING } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = VIEWING.field;
export const VIEWING_FIELDS_VIEW = uid('view.viewing.fields');

export default defineView(
  fieldsView(VIEWING_FIELDS_VIEW, 'بيانات المعاينة', VIEWING.object, [
    F.startsAt,
    F.status,
    F.mode,
    F.outcome,
    F.alsoWent,
    F.feePercent,
    F.feeAgreedAt,
    F.viewingFee,
    F.notes,
    F.createdAt,
    F.createdBy,
    F.updatedAt,
    F.updatedBy,
  ]),
);
