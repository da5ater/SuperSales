import { definePageLayout, PageLayoutTabLayoutMode, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { DEAL, DECISIONS_FRONT_COMPONENT, HEALTH_FRONT_COMPONENT, LISTING, NEW_LISTINGS_FRONT_COMPONENT, OPS_EVENT, RUNNING_NOW_FRONT_COMPONENT, TODAY, TODAY_QUOTA_FRONT_COMPONENT, uid, VIEWING } from 'src/ids';
import { chart, idField, selectFilter } from 'src/page-layouts/charts';
import { marketingTab } from 'src/page-layouts/marketing-tab';
import { PULSE_VIEW } from 'src/views/pulse.view';
import { TODAY_CALLS_VIEW } from 'src/views/today-calls.view';
import { TODAY_VIEWINGS_VIEW } from 'src/views/today-viewings.view';
import { TODAY_VIVIA_GAPS_VIEW } from 'src/views/today-vivia-gaps.view';

// Keep the viewing table independent of decisions so it stays available on an empty queue.
// The salesperson seat sees Twenty's no-permission card in الصفقات الشغالة and النبض.
export default definePageLayout({
  universalIdentifier: TODAY.page,
  name: 'اليوم',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: TODAY.tab,
      title: 'اليوم',
      icon: 'IconSun',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        {
          universalIdentifier: uid('pageLayout.today.widget.viewings'),
          title: 'المعاينات الجاية',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: VIEWING.object,
          gridPosition: { row: 0, column: 0, rowSpan: 6, columnSpan: 12 },
          configuration: { configurationType: 'RECORD_TABLE', viewId: TODAY_VIEWINGS_VIEW } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.decisions'),
          title: 'القرارات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 6, column: 0, rowSpan: 20, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: DECISIONS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.quota'),
          title: 'حصة النهارده',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 26, column: 0, rowSpan: 4, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: TODAY_QUOTA_FRONT_COMPONENT } as never,
        },
      ],
    },
    {
      universalIdentifier: uid('pageLayout.today.agentWork'),
      title: 'شغل المساعد',
      icon: 'IconActivity',
      position: 1,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        {
          universalIdentifier: uid('pageLayout.today.widget.calls'),
          title: 'مكالمات النهارده',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
          gridPosition: { row: 0, column: 0, rowSpan: 9, columnSpan: 6 },
          configuration: { configurationType: 'RECORD_TABLE', viewId: TODAY_CALLS_VIEW } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.viviaGaps'),
          title: 'عروض ناقصها حاجة لفيفيا',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: LISTING.object,
          gridPosition: { row: 0, column: 6, rowSpan: 9, columnSpan: 6 },
          configuration: { configurationType: 'RECORD_TABLE', viewId: TODAY_VIVIA_GAPS_VIEW } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.newListings'),
          title: 'جديد',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 9, column: 0, rowSpan: 6, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: NEW_LISTINGS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.runningNow'),
          title: 'شغال دلوقتي',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 15, column: 0, rowSpan: 5, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: RUNNING_NOW_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.health'),
          title: 'صحة الأقسام',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 20, column: 0, rowSpan: 8, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: HEALTH_FRONT_COMPONENT } as never,
        },
        // The deals still in progress, one bar per stage; a closed or fell-through deal needs nothing today, and
        // the full board is الصفقات حسب المرحلة on الصفقات.
        chart('pageLayout.today', 'deals', 'الصفقات الشغالة', DEAL.object, { row: 28, column: 0, rowSpan: 9, columnSpan: 12 }, {
          configurationType: 'BAR_CHART',
          aggregateFieldMetadataUniversalIdentifier: idField(DEAL.object),
          aggregateOperation: 'COUNT',
          primaryAxisGroupByFieldMetadataUniversalIdentifier: DEAL.field.stage,
          primaryAxisOrderBy: 'FIELD_POSITION_ASC',
          omitNullValues: true,
          layout: 'HORIZONTAL',
          displayDataLabel: true,
          color: 'blue',
          filter: selectFilter(DEAL.field.stage, 'IS', ['AGREED', 'CONTRACT_SIGNED']),
        }),
        {
          universalIdentifier: uid('pageLayout.today.widget.pulse'),
          title: 'النبض',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: OPS_EVENT.object,
          gridPosition: { row: 37, column: 0, rowSpan: 16, columnSpan: 12 },
          // A RECORD_TABLE names its view by viewId (a universal id), like a FIELD widget.
          configuration: { configurationType: 'RECORD_TABLE', viewId: PULSE_VIEW } as never,
        },
      ],
    },
    marketingTab('pageLayout.today', 2),
  ],
});
