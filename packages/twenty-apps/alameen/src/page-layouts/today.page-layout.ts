import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { DECISIONS_FRONT_COMPONENT, NEW_LISTINGS_FRONT_COMPONENT, OPS_EVENT, TODAY, uid } from 'src/ids';
import { PULSE_VIEW } from 'src/views/pulse.view';

// اليوم: a standalone page (/page/<id>), first in the menu, opened by the desktop shell (B4) at start. Three
// widgets, top to bottom: جديد (listings from the last 48 h this user has not opened), القرارات (every module's
// open decisions in one ranked list, src/decisions) and النبض (the event feed). A new kind of decision is an
// entry in a module's `decisions`, never a widget here.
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
          universalIdentifier: uid('pageLayout.today.widget.newListings'),
          title: 'جديد',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 0, column: 0, rowSpan: 6, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: NEW_LISTINGS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.decisions'),
          title: 'القرارات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 6, column: 0, rowSpan: 18, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: DECISIONS_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid('pageLayout.today.widget.pulse'),
          title: 'النبض',
          type: 'RECORD_TABLE',
          objectUniversalIdentifier: OPS_EVENT.object,
          gridPosition: { row: 24, column: 0, rowSpan: 16, columnSpan: 12 },
          // A RECORD_TABLE names its view by viewId (a universal id), like a FIELD widget.
          configuration: { configurationType: 'RECORD_TABLE', viewId: PULSE_VIEW } as never,
        },
      ],
    },
  ],
});
