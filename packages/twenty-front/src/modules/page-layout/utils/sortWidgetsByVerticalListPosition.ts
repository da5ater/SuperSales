import { type PageLayoutWidget } from '@/page-layout/types/PageLayoutWidget';
import { isVerticalListPosition } from '@/page-layout/utils/isVerticalListPosition';
import { isDefined } from 'twenty-shared/utils';

const getVerticalListIndex = (widget: PageLayoutWidget): number => {
  // App manifests only provide gridPosition, including for vertical lists.
  if (!isDefined(widget.position)) {
    return widget.gridPosition?.row ?? 0;
  }

  return isVerticalListPosition(widget.position) ? widget.position.index : 0;
};

export const sortWidgetsByVerticalListPosition = (
  widgets: PageLayoutWidget[],
): PageLayoutWidget[] =>
  [...widgets].sort(
    (widgetA, widgetB) =>
      getVerticalListIndex(widgetA) - getVerticalListIndex(widgetB),
  );
