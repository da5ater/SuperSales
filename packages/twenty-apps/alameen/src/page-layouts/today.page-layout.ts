import { definePageLayout, PageLayoutTabLayoutMode, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { DECISIONS_FRONT_COMPONENT, HEALTH_FRONT_COMPONENT, LISTING, NEW_LISTINGS_FRONT_COMPONENT, OPS_EVENT, RUNNING_NOW_FRONT_COMPONENT, TODAY, TODAY_QUOTA_FRONT_COMPONENT, uid } from 'src/ids';
import { PULSE_VIEW } from 'src/views/pulse.view';
import { TODAY_CALLS_VIEW } from 'src/views/today-calls.view';
import { TODAY_VIVIA_GAPS_VIEW } from 'src/views/today-vivia-gaps.view';

// اليوم: a standalone page (/page/<id>), first in the menu, opened by the desktop shell (B4) at start. Top to
// bottom: حصة النهارده (the gap to this month's target and today's share of the calls it takes, #74), جديد
// (listings from the last 48 h this user has not opened), شغال دلوقتي (the background job runs going on now,
// src/running), صحة الأقسام (whether each module ran lately, and its kill switches, src/health), القرارات (every
// module's open decisions in one ranked list, src/decisions) with two plain lists beside it, مكالمات النهارده and
// عروض ناقصها حاجة لفيفيا (B16), then النبض (the event feed). A new kind of decision is an entry in a module's
// `decisions`, never a widget here.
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
          universalIdentifier: uid('pageLayout.today.widget.quota'),
          title: 'حصة النهارده',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 0, column: 0, rowSpan: 4, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: TODAY_QUOTA_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.newListings'),
          title: 'جديد',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 4, column: 0, rowSpan: 6, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: NEW_LISTINGS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.runningNow'),
          title: 'شغال دلوقتي',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 10, column: 0, rowSpan: 5, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: RUNNING_NOW_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.health'),
          title: 'صحة الأقسام',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 15, column: 0, rowSpan: 8, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: HEALTH_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.decisions'),
          title: 'القرارات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 23, column: 0, rowSpan: 18, columnSpan: 8 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: DECISIONS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.calls'),
          title: 'مكالمات النهارده',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
          gridPosition: { row: 23, column: 8, rowSpan: 9, columnSpan: 4 },
          configuration: { configurationType: 'RECORD_TABLE', viewId: TODAY_CALLS_VIEW } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.viviaGaps'),
          title: 'عروض ناقصها حاجة لفيفيا',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: LISTING.object,
          gridPosition: { row: 32, column: 8, rowSpan: 9, columnSpan: 4 },
          configuration: { configurationType: 'RECORD_TABLE', viewId: TODAY_VIVIA_GAPS_VIEW } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.pulse'),
          title: 'النبض',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: OPS_EVENT.object,
          gridPosition: { row: 41, column: 0, rowSpan: 16, columnSpan: 12 },
          // A RECORD_TABLE names its view by viewId (a universal id), like a FIELD widget.
          configuration: { configurationType: 'RECORD_TABLE', viewId: PULSE_VIEW } as never,
        },
      ],
    },
  ],
});
