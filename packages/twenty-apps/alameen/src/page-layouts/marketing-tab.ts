import { PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { frontComponent, listTab } from 'src/page-layouts/record-page';
import { uid } from 'src/ids';

export const marketingTab = (key: string, position: number) => {
  const widget = frontComponent(key, 'marketing', uid('frontComponent.marketing'), 'حملات التسويق', 0);
  const tab = listTab(key, 'marketing', 'التسويق', 'IconMovie', position, [widget]);
  if (key === 'pageLayout.listing') return tab;
  return {
    ...tab,
    layoutMode: PageLayoutTabLayoutMode.GRID,
    widgets: [{ ...widget, gridPosition: { ...widget.gridPosition, rowSpan: 12 } }],
  };
};
