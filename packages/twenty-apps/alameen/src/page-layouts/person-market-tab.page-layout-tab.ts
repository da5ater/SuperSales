import { definePageLayoutTab, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { relationCard } from 'src/page-layouts/record-page';

const KEY = 'pageLayout.person.market';

// Twenty's Person record page (twenty-shared STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS
// .personRecordPage, not exported by the npm twenty-sdk 2.9.0).
export const PERSON_RECORD_PAGE = '20202020-a102-4002-8002-ae0a1ea11002';

// A tab on Twenty's Person page: the sightings this person posted and the listings they own.
export default definePageLayoutTab({
  universalIdentifier: uid(KEY),
  pageLayoutUniversalIdentifier: PERSON_RECORD_PAGE,
  title: 'العقارات',
  icon: 'IconBuildingCommunity',
  position: 150,
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets: [
    relationCard(KEY, PERSON.postedSightings, 'ظهورات نزلها', 0),
    relationCard(KEY, PERSON.ownedListings, 'عروضه', 1),
  ],
});
