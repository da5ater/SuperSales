import { definePageLayoutTab, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { PERSON_RECORD_PAGE } from 'src/page-layouts/person-market-tab.page-layout-tab';
import { relationCard } from 'src/page-layouts/record-page';
import { PERSON_LEAD_FIELDS_VIEW } from 'src/views/person-lead-fields.view';

const KEY = 'pageLayout.person.wishes';

// A tab on Twenty's Person page for the lead: stages, follow-up, source and broker fields, then the buyer's
// wishes, the offers matched to them and the calls with them.
export default definePageLayoutTab({
  universalIdentifier: uid(KEY),
  pageLayoutUniversalIdentifier: PERSON_RECORD_PAGE,
  title: 'العميل',
  icon: 'IconUserSearch',
  position: 140,
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets: [
    {
      universalIdentifier: uid(`${KEY}.widget.leadFields`),
      title: 'بيانات العميل',
      type: 'FIELDS',
      configuration: { configurationType: 'FIELDS', viewUniversalIdentifier: PERSON_LEAD_FIELDS_VIEW } as never,
    },
    relationCard(KEY, PERSON.wishes, 'طلباته', 1),
    relationCard(KEY, PERSON.matches, 'مطابقاته', 2),
    relationCard(KEY, PERSON.calls, 'مكالماته', 3),
  ],
});
