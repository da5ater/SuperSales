import { definePageLayoutTab, PageLayoutTabLayoutMode, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { OFFICE, OFFICE_B15, OFFICE_B73, OFFICE_EVIDENCE_FRONT_COMPONENT, uid } from 'src/ids';
import { frontComponent, relationCard, relationTable } from 'src/page-layouts/record-page';
import { GROUP_POSTS_OF_OFFICE_VIEW } from 'src/views/group-posts-of-office.view';
import { SHARES_OF_OFFICE_VIEW } from 'src/views/listing-shares-of-office.view';
import { OFFICE_FIELDS_VIEW } from 'src/views/office-fields.view';

const KEY = 'pageLayout.company.office';

// Twenty's Company record page (twenty-shared STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS
// .companyRecordPage, not exported by the npm twenty-sdk 2.9.0).
const COMPANY_RECORD_PAGE = '20202020-a101-4001-8001-c0aba11c0001';

// The office's own tab on Twenty's Company page. Position 5 puts it before Twenty's Home tab (10), and the
// first tab is the one Twenty pins on the left. make-it-ours removes the cards of Twenty's Home tab
// (its fields card shows Account Owner, which Twenty refuses to turn off), so Twenty hides that tab.
export default definePageLayoutTab({
  universalIdentifier: uid(KEY),
  pageLayoutUniversalIdentifier: COMPANY_RECORD_PAGE,
  title: 'المكتب',
  icon: 'IconBuildingStore',
  position: 5,
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets: [
    frontComponent(KEY, 'officeEvidence', OFFICE_EVIDENCE_FRONT_COMPONENT, 'نشاط المكتب', 0),
    relationCard(KEY, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.fields.people.universalIdentifier, 'أشخاص مرتبطون بالمكتب', 1),
    {
      universalIdentifier: uid(`${KEY}.widget.fields`),
      title: 'البيانات',
      type: 'FIELDS',
      gridPosition: { row: 2, column: 0, rowSpan: 1, columnSpan: 12 },
      // A FIELDS configuration names its view by viewUniversalIdentifier (see recordPage()).
      configuration: { configurationType: 'FIELDS', viewUniversalIdentifier: OFFICE_FIELDS_VIEW } as never,
    },
    relationCard(KEY, OFFICE.area, 'المنطقة', 3),
    // The listings we shared with this office and the split agreed (#73). A table, not a card: a card for a
    // one-to-many to an object made in the same install fails the whole install on Twenty 2.9.
    relationTable(KEY, 'listingShares', OFFICE_B73.listingShares, SHARES_OF_OFFICE_VIEW, 'عروض اتشاركت معاه', 4),
    relationTable(KEY, 'groupPosts', OFFICE_B15.groupPosts, GROUP_POSTS_OF_OFFICE_VIEW, 'بوستاته في الجروبات', 5),
  ],
});
