import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { CONNECTIONS, CONNECTIONS_FRONT_COMPONENT, uid } from 'src/ids';

// الاتصالات (#148): the outside accounts the system works through, one card each, on a standalone page last in
// the menu. One widget: the cards are a front component over /s/connections.
export default definePageLayout({
  universalIdentifier: CONNECTIONS.page,
  name: 'الاتصالات',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: CONNECTIONS.tab,
      title: 'الاتصالات',
      icon: 'IconPlugConnected',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        {
          universalIdentifier: uid('pageLayout.connections.widget.cards'),
          title: 'الحسابات',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 0, column: 0, rowSpan: 10, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: CONNECTIONS_FRONT_COMPONENT } as never,
        },
      ],
    },
  ],
});
