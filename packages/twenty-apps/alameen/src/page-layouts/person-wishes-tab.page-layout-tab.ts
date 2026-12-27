import { definePageLayoutTab, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { B8_REVERSE, BUYER_CONTEXT_FRONT_COMPONENT, PERSON, PERSON_B11, PERSON_B60, PERSON_B65, PERSON_B67, uid } from 'src/ids';
import { PERSON_RECORD_PAGE } from 'src/page-layouts/person-market-tab.page-layout-tab';
import { frontComponent, relationCard, relationTable } from 'src/page-layouts/record-page';
import { DEALS_OF_BUYER_VIEW } from 'src/views/deals-of-buyer.view';
import { PERSON_LEAD_FIELDS_VIEW } from 'src/views/person-lead-fields.view';
import { PROPOSALS_OF_BUYER_VIEW } from 'src/views/proposals-of-buyer.view';

const KEY = 'pageLayout.person.wishes';

// A tab on Twenty's Person page for the lead: stages, follow-up, source and broker fields, then the buyer's
// wishes, the offers matched to them, the listings proposed to them (a table: a card of an object made in the
// same install fails it), the calls with them, who sent them to us, the post or ad they came from (B11) and whom they sent (#67), and the sale a
// must-sell-first buyer waits on, both ways (#60).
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
    relationCard(KEY, PERSON_B60.sellFirstLead, 'البيعة اللي مستنيها', 1),
    frontComponent(KEY, 'buyerContext', BUYER_CONTEXT_FRONT_COMPONENT, 'طلب المشتري والعروض', 2),
    relationCard(KEY, PERSON.wishes, 'طلباته', 3),
    relationTable(KEY, 'proposals', PERSON_B65.proposals, PROPOSALS_OF_BUYER_VIEW, 'اترشح له', 4),
    relationCard(KEY, PERSON.calls, 'مكالماته', 5),
    relationCard(KEY, PERSON_B67.referredBy, 'جه عن طريق', 6),
    relationCard(KEY, PERSON_B11.sourcePost, 'جه من بوست', 7),
    relationCard(KEY, PERSON_B67.referrals, 'رشّح لنا', 8),
    relationCard(KEY, PERSON_B60.buyersWaitingOnSale, 'مشترين مستنيين بيعته', 9),
    relationTable(KEY, 'buyerDeals', B8_REVERSE.personDealsAsBuyer, DEALS_OF_BUYER_VIEW, 'صفقات المشتري', 10),
  ],
});
