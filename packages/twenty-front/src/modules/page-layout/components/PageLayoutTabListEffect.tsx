import { useIsPageLayoutInEditMode } from '@/page-layout/hooks/useIsPageLayoutInEditMode';
import { type PageLayoutTab } from '@/page-layout/types/PageLayoutTab';
import { getPageLayoutTabListInitialActiveTabId } from '@/page-layout/utils/getPageLayoutTabListInitialActiveTabId';
import { useLayoutRenderingContext } from '@/ui/layout/contexts/LayoutRenderingContext';
import { activeTabIdComponentState } from '@/ui/layout/tab-list/states/activeTabIdComponentState';
import { type TabListProps } from '@/ui/layout/tab-list/types/TabListProps';
import { useIsMobile } from '@/ui/utilities/responsive/hooks/useIsMobile';
import { useAtomComponentState } from '@/ui/utilities/state/jotai/hooks/useAtomComponentState';
import { useEffect, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { PageLayoutType } from '~/generated-metadata/graphql';

type PageLayoutTabListEffectProps = Pick<
  TabListProps,
  'componentInstanceId' | 'onChangeTab'
> & {
  tabs: PageLayoutTab[];
  defaultTabToFocusOnMobileAndSidePanelId?: string;
};

export const PageLayoutTabListEffect = ({
  tabs,
  onChangeTab,
  componentInstanceId,
  defaultTabToFocusOnMobileAndSidePanelId,
}: PageLayoutTabListEffectProps) => {
  const [activeTabId, setActiveTabId] = useAtomComponentState(
    activeTabIdComponentState,
    componentInstanceId,
  );

  const isMobile = useIsMobile();
  const { isInSidePanel, layoutType } = useLayoutRenderingContext();
  const isInEditMode = useIsPageLayoutInEditMode();
  const { hash } = useLocation();
  const navigationType = useNavigationType();
  const [previousHashedRecord, setPreviousHashedRecord] = useState<
    string | null
  >(null);
  const isRecordPage =
    layoutType === PageLayoutType.RECORD_PAGE &&
    !isInSidePanel &&
    !isInEditMode;

  useEffect(() => {
    setPreviousHashedRecord(isRecordPage && hash ? componentInstanceId : null);
  }, [componentInstanceId, hash, isRecordPage]);

  const shouldUseDefaultTab =
    isRecordPage &&
    previousHashedRecord === componentInstanceId &&
    navigationType === 'POP' &&
    hash === '';

  const initialActiveTabId = getPageLayoutTabListInitialActiveTabId({
    activeTabId: shouldUseDefaultTab ? null : activeTabId,
    tabs,
    defaultTabToFocusOnMobileAndSidePanelId,
    isMobile,
    isInSidePanel,
  });

  useEffect(() => {
    setActiveTabId(initialActiveTabId);
    onChangeTab?.(initialActiveTabId || '');
  }, [initialActiveTabId, onChangeTab, setActiveTabId]);

  return null;
};
