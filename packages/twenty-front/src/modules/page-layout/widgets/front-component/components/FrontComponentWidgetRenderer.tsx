import { styled } from '@linaria/react';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

import { ListingNavigation } from '@/page-layout/widgets/front-component/components/ListingNavigation';
import { trackDecisionReturn } from '@/page-layout/widgets/front-component/utils/trackDecisionReturn';

import { isDefined } from 'twenty-shared/utils';

import { currentWorkspaceMemberState } from '@/auth/states/currentWorkspaceMemberState';
import { usePageLayoutContentContext } from '@/page-layout/contexts/PageLayoutContentContext';
import { useIsPageLayoutInEditMode } from '@/page-layout/hooks/useIsPageLayoutInEditMode';
import { type PageLayoutWidget } from '@/page-layout/types/PageLayoutWidget';
import { PageLayoutWidgetNoDataDisplay } from '@/page-layout/widgets/components/PageLayoutWidgetNoDataDisplay';
import { handlePriceHistoryKeyDown } from '@/page-layout/widgets/front-component/utils/handlePriceHistoryKeyDown';
import { isWidgetConfigurationOfType } from '@/side-panel/pages/page-layout/utils/isWidgetConfigurationOfType';
import { useLayoutRenderingContext } from '@/ui/layout/contexts/LayoutRenderingContext';
import { useAtomStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomStateValue';
import { PageLayoutTabLayoutMode } from '~/generated-metadata/graphql';

const StyledContainer = styled.div<{
  isCanvasLayout: boolean;
  isInEditMode: boolean;
}>`
  height: 100%;
  overflow: ${({ isCanvasLayout }) => (isCanvasLayout ? 'visible' : 'auto')};
  pointer-events: ${({ isInEditMode }) => (isInEditMode ? 'none' : 'auto')};
  width: 100%;
`;

const FrontComponentRenderer = lazy(() =>
  import('@/front-components/components/FrontComponentRenderer').then(
    (module) => ({ default: module.FrontComponentRenderer }),
  ),
);

type FrontComponentWidgetRendererProps = {
  widget: PageLayoutWidget;
};

export const FrontComponentWidgetRenderer = ({
  widget,
}: FrontComponentWidgetRendererProps) => {
  const isPageLayoutInEditMode = useIsPageLayoutInEditMode();
  const { layoutMode } = usePageLayoutContentContext();
  const { targetRecordIdentifier } = useLayoutRenderingContext();

  const container = useRef<HTMLDivElement>(null);
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const memberId = useAtomStateValue(currentWorkspaceMemberState)?.id;

  useEffect(() => {
    if (container.current && memberId && !isPageLayoutInEditMode) {
      return trackDecisionReturn(
        container.current,
        widget.id,
        key,
        navigationType === 'POP',
        memberId,
      );
    }
  }, [widget.id, key, navigationType, memberId, isPageLayoutInEditMode]);

  const configuration = widget.configuration;

  if (
    !isDefined(configuration) ||
    !isWidgetConfigurationOfType(configuration, 'FrontComponentConfiguration')
  ) {
    return <PageLayoutWidgetNoDataDisplay />;
  }

  const frontComponentId = configuration.frontComponentId;
  const selectedRecordIds = isDefined(targetRecordIdentifier?.id)
    ? [targetRecordIdentifier.id]
    : undefined;

  return (
    <StyledContainer
      ref={container}
      isCanvasLayout={layoutMode === PageLayoutTabLayoutMode.CANVAS}
      isInEditMode={isPageLayoutInEditMode}
      onKeyDown={isPageLayoutInEditMode ? undefined : handlePriceHistoryKeyDown}
    >
      {!isPageLayoutInEditMode && (
        <ListingNavigation
          key={memberId}
          container={container}
          widgetId={widget.id}
        />
      )}
      <Suspense fallback={null}>
        <FrontComponentRenderer
          frontComponentId={frontComponentId}
          selectedRecordIds={selectedRecordIds}
        />
      </Suspense>
    </StyledContainer>
  );
};
