import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { DECISIONS_FRONT_COMPONENT, TODAY, uid } from 'src/ids';

// اليوم: a standalone page (/page/<id>), first in the menu, opened by the desktop shell (B4) at start. It
// holds one widget, القرارات: every module's open decisions in one ranked list (src/decisions). A new kind of
// decision is an entry in a module's `decisions`, never a widget here.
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
          universalIdentifier: uid('pageLayout.today.widget.decisions'),
          title: 'القرارات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 0, column: 0, rowSpan: 18, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: DECISIONS_FRONT_COMPONENT } as never,
        },
      ],
    },
  ],
});
