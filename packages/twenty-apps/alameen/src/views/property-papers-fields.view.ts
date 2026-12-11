import { defineView } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const F = PROPERTY.field;
export const PROPERTY_PAPERS_FIELDS_VIEW = uid('view.property.fields.papers');

// The الورق tab on the Property page: the licence, then the papers we saw and who checked them.
export default defineView(
  fieldsView(PROPERTY_PAPERS_FIELDS_VIEW, 'ورق العقار', PROPERTY.object, [
    F.licenceStatus,
    F.papersSeen,
    F.titleHolder,
    F.coOwners,
    F.papersCheckedAt,
    F.papersCheckedBy,
  ]),
);
