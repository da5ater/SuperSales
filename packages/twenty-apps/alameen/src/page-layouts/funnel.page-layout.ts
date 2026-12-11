import { definePageLayout, PageLayoutTabLayoutMode, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { CALL, PERSON, PROPERTY, REPORTS, VIEWING, WISH_AREA } from 'src/ids';
import { count, countBar, countPie, selectFilter } from 'src/page-layouts/charts';

const KEY = 'pageLayout.funnel';
const PERSON_OBJECT = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier;

// القمع (B11, #50): where people stand, how calls and viewings went, and supply against demand per area.
// Only Twenty's chart widgets. Rates between steps wait for a derived number (a chart cannot divide).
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
        countBar(KEY, 'buyers', 'المشترين حسب المرحلة', PERSON_OBJECT, PERSON.buyerStage, { row: 2, column: 0, rowSpan: 7, columnSpan: 6 }, 'blue'),
        countBar(KEY, 'sellers', 'البايعين حسب المرحلة', PERSON_OBJECT, PERSON.sellerStage, { row: 2, column: 6, rowSpan: 7, columnSpan: 6 }, 'green'),
        countPie(KEY, 'callsByOutcome', 'المكالمات حسب النتيجة', CALL.object, CALL.field.outcome, { row: 9, column: 0, rowSpan: 6, columnSpan: 6 }),
        countPie(KEY, 'viewingsByStatus', 'المعاينات حسب الحالة', VIEWING.object, VIEWING.field.status, { row: 9, column: 6, rowSpan: 6, columnSpan: 6 }),
        countBar(KEY, 'demandByArea', 'الطلب حسب المنطقة', WISH_AREA.object, { relation: WISH_AREA.field.area }, { row: 15, column: 0, rowSpan: 7, columnSpan: 6 }, 'purple'),
        countBar(KEY, 'supplyByArea', 'العقارات حسب المنطقة', PROPERTY.object, { relation: PROPERTY.field.area }, { row: 15, column: 6, rowSpan: 7, columnSpan: 6 }, 'orange'),
      ],
    },
  ],
});
