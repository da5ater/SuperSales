import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewType } from 'twenty-sdk/define';

import { OFFICE, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const COMPANY = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company;
export const OFFICES_VIEW = uid('view.offices');

// Twenty's Company object as Offices: our columns only. The menu item المكاتب opens this view; Twenty's
// own "All" view of Company stays, but nothing links to it.
export default defineView({
  universalIdentifier: OFFICES_VIEW,
  name: 'المكاتب',
  objectUniversalIdentifier: COMPANY.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconBuildingStore',
  position: -1,
  fields: columns('view.offices', [
    COMPANY.fields.name.universalIdentifier,
    OFFICE.officeType,
    OFFICE.area,
    OFFICE.relationship,
    OFFICE.phones,
    OFFICE.facebookPage,
    OFFICE.listingsSeen,
    COMPANY.fields.people.universalIdentifier,
  ]),
});
