import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

const COMPANY = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company;
const F = COMPANY.fields;
export const OFFICE_FIELDS_VIEW = uid('view.office.fields');

// The fields card of the office tab (src/page-layouts/office-tab.page-layout-tab.ts): our fields only.
// Relations show as cards on that tab.
export default defineView(
  fieldsView(OFFICE_FIELDS_VIEW, 'بيانات المكتب', COMPANY.universalIdentifier, [
    OFFICE.officeType,
    OFFICE.relationship,
    OFFICE.phones,
    OFFICE.facebookPage,
    OFFICE.listingsSeen,
    F.createdAt.universalIdentifier,
    F.createdBy.universalIdentifier,
    F.updatedAt.universalIdentifier,
    F.updatedBy.universalIdentifier,
  ]),
);
