import { definePageLayout, PageLayoutTabLayoutMode, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { CALL, FUNNEL_RATES_FRONT_COMPONENT, PERSON, POST_REPORT_FRONT_COMPONENT, PROPERTY, REPORTS, uid, VIEWING, WISH_AREA } from 'src/ids';
import { count, countBar, countPie, selectFilter } from 'src/page-layouts/charts';

const KEY = 'pageLayout.funnel';
const PERSON_OBJECT = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// القمع (B11, #50): where people stand, how calls and viewings went, and supply against demand per area.
// Twenty's chart widgets count; a chart cannot divide, so close rate and rate per step come from the النسب widget
// (a route that reads the counts and a front component that shows them). الإعلانات والبوستات at the bottom does the
// same for leads per post (slice 4).
export default definePageLayout({
  universalIdentifier: REPORTS.funnel.page,
  name: 'القمع',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: REPORTS.funnel.tab,
      title: 'القمع',
      icon: 'IconFilter',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        count(CALL.object, 'كل المكالمات', 'calls', KEY, { row: 0, column: 0, rowSpan: 2, columnSpan: 6 }),
        count(VIEWING.object, 'معاينات اتعملت', 'viewingsDone', KEY, { row: 0, column: 6, rowSpan: 2, columnSpan: 6 }, selectFilter(VIEWING.field.status, 'IS', ['DONE'])),
        {
          universalIdentifier: uid(`${KEY}.widget.rates`),
          title: 'النسب',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 2, column: 0, rowSpan: 9, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: FUNNEL_RATES_FRONT_COMPONENT } as never,
        },
        countBar(KEY, 'buyers', 'المشترين حسب المرحلة', PERSON_OBJECT, PERSON.buyerStage, { row: 11, column: 0, rowSpan: 7, columnSpan: 6 }, 'blue'),
        countBar(KEY, 'sellers', 'البايعين حسب المرحلة', PERSON_OBJECT, PERSON.sellerStage, { row: 11, column: 6, rowSpan: 7, columnSpan: 6 }, 'green'),
        countPie(KEY, 'callsByOutcome', 'المكالمات حسب النتيجة', CALL.object, CALL.field.outcome, { row: 18, column: 0, rowSpan: 6, columnSpan: 6 }),
        countPie(KEY, 'viewingsByStatus', 'المعاينات حسب الحالة', VIEWING.object, VIEWING.field.status, { row: 18, column: 6, rowSpan: 6, columnSpan: 6 }),
        countBar(KEY, 'demandByArea', 'الطلب حسب المنطقة', WISH_AREA.object, { relation: WISH_AREA.field.area }, { row: 24, column: 0, rowSpan: 7, columnSpan: 6 }, 'purple'),
        countBar(KEY, 'supplyByArea', 'العقارات حسب المنطقة', PROPERTY.object, { relation: PROPERTY.field.area }, { row: 24, column: 6, rowSpan: 7, columnSpan: 6 }, 'orange'),
        {
          universalIdentifier: uid(`${KEY}.widget.postReport`),
          title: 'الإعلانات والبوستات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 31, column: 0, rowSpan: 10, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: POST_REPORT_FRONT_COMPONENT } as never,
        },
      ],
    },
  ],
});
