import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { TODAY, uid } from 'src/ids';
import { SECTIONS } from 'src/today/sections';

const ROWS_PER_SECTION = 6;

// اليوم: a standalone page (/page/<id>), first in the menu, opened by the desktop shell (B4) at start.
// Each section is a table widget stacked under the one before.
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
      widgets: SECTIONS.map((section, index) => ({
        universalIdentifier: uid(`pageLayout.today.widget.${section.key}`),
        title: section.title,
        type: 'RECORD_TABLE',
        objectUniversalIdentifier: section.objectUniversalIdentifier,
        gridPosition: { row: index * ROWS_PER_SECTION, column: 0, rowSpan: ROWS_PER_SECTION, columnSpan: 12 },
        // A RECORD_TABLE configuration names its view by universal identifier under viewId.
        configuration: { configurationType: 'RECORD_TABLE', viewId: section.viewUniversalIdentifier } as never,
      })),
    },
  ],
});
