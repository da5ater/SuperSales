import { type PageLayoutTab } from '@/page-layout/types/PageLayoutTab';
import { RootStackingContextZIndices } from '@/ui/layout/constants/RootStackingContextZIndices';
import { TabListFromUrlOptionalEffect } from '@/ui/layout/tab-list/components/TabListFromUrlOptionalEffect';
import { TAB_LIST_HEIGHT } from '@/ui/layout/tab-list/constants/TabListHeight';
import { activeTabIdComponentState } from '@/ui/layout/tab-list/states/activeTabIdComponentState';
import { useAtomComponentState } from '@/ui/utilities/state/jotai/hooks/useAtomComponentState';
import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
} from '@floating-ui/react';
import { styled } from '@linaria/react';
import { useLingui } from '@lingui/react/macro';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { isDefined } from 'twenty-shared/utils';
import { IconChevronDown, useIcons } from 'twenty-ui/display';
import { themeCssVariables } from 'twenty-ui/theme-constants';

const StyledTabs = styled.div`
  border-bottom: 1px solid ${themeCssVariables.border.color.light};
  display: flex;
  flex-wrap: wrap;
  gap: ${themeCssVariables.spacing[1]};
  padding-inline: ${themeCssVariables.spacing[2]};
`;

const StyledTab = styled.button<{ to?: string }>`
  align-items: center;
  background: transparent;
  border: 0;
  color: ${themeCssVariables.font.color.secondary};
  cursor: pointer;
  display: flex;
  font: inherit;
  font-weight: ${themeCssVariables.font.weight.medium};
  gap: ${themeCssVariables.spacing[1]};
  min-height: ${TAB_LIST_HEIGHT};
  min-width: 0;
  overflow-wrap: anywhere;
  padding-inline: ${themeCssVariables.spacing[2]};
  text-align: start;
  text-decoration: none;

  svg {
    flex-shrink: 0;
  }

  &[aria-current='true'] {
    box-shadow: inset 0 -1px ${themeCssVariables.border.color.inverted};
    color: ${themeCssVariables.font.color.primary};
  }

  @media (hover: hover) and (pointer: fine) {
    &:hover {
      background: ${themeCssVariables.background.tertiary};
    }
  }

  &:active {
    background: ${themeCssVariables.background.quaternary};
  }

  &:focus-visible {
    outline: 2px solid ${themeCssVariables.color.blue};
    outline-offset: -2px;
  }
`;

const StyledMoreTabs = styled.div`
  background: ${themeCssVariables.background.primary};
  border: 1px solid ${themeCssVariables.border.color.medium};
  border-radius: ${themeCssVariables.border.radius.md};
  box-shadow: ${themeCssVariables.boxShadow.strong};
  box-sizing: border-box;
  display: grid;
  overflow-y: auto;
  padding: ${themeCssVariables.spacing[1]};
  width: min(200px, 90vw);
  z-index: ${RootStackingContextZIndices.DropdownPortalBelowModal};

  ${StyledTab} {
    border-radius: ${themeCssVariables.border.radius.sm};

    &[aria-current='true'] {
      background: ${themeCssVariables.background.tertiary};
      box-shadow: none;
    }
  }
`;

type AlameenRecordTabsProps = {
  tabs: PageLayoutTab[];
  primaryCount: number;
  isInSidePanel: boolean;
};

export const AlameenRecordTabs = ({
  tabs,
  primaryCount,
  isInSidePanel,
}: AlameenRecordTabsProps) => {
  const { t } = useLingui();
  const { getIcon } = useIcons();
  const [activeTabId, setActiveTabId] = useAtomComponentState(
    activeTabIdComponentState,
  );
  const [isOpen, setIsOpen] = useState(false);
  const moreTabsId = useId();
  const moreTabs = tabs.slice(primaryCount);
  const activeMoreTab = moreTabs.find((tab) => tab.id === activeTabId);
  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'bottom-start',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip(),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply: ({ availableHeight, elements }) => {
          elements.floating.style.maxHeight = `${availableHeight}px`;
        },
      }),
    ],
  });
  const dismiss = useDismiss(context, { bubbles: false });

  const renderTab = (tab: PageLayoutTab) => {
    const Icon = isDefined(tab.icon) ? getIcon(tab.icon) : undefined;

    return (
      <StyledTab
        key={tab.id}
        as={isInSidePanel ? 'button' : Link}
        type={isInSidePanel ? 'button' : undefined}
        to={isInSidePanel ? undefined : `#${tab.id}`}
        data-testid={`tab-${tab.id}`}
        aria-current={tab.id === activeTabId}
        onClick={() => {
          setIsOpen(false);
          if (isInSidePanel) {
            setActiveTabId(tab.id);
          }
        }}
      >
        {Icon && <Icon size={16} aria-hidden />}
        <bdi>{tab.title}</bdi>
      </StyledTab>
    );
  };

  return (
    <StyledTabs>
      <TabListFromUrlOptionalEffect
        isInSidePanel={isInSidePanel}
        tabListIds={tabs.map((tab) => tab.id)}
      />
      {tabs.slice(0, primaryCount).map(renderTab)}
      {moreTabs.length > 0 && (
        <StyledTab
          type="button"
          ref={refs.setReference}
          data-testid="tab-tab-more-button"
          aria-current={isDefined(activeMoreTab)}
          aria-controls={isOpen ? moreTabsId : undefined}
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={dismiss.reference?.onKeyDown}
        >
          {t`More`}
          {activeMoreTab && <bdi>{activeMoreTab.title}</bdi>}
          <IconChevronDown size={16} aria-hidden />
        </StyledTab>
      )}
      {isOpen && moreTabs.length > 0 && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <StyledMoreTabs
              ref={refs.setFloating}
              id={moreTabsId}
              style={floatingStyles}
              onKeyDown={dismiss.floating?.onKeyDown}
            >
              {moreTabs.map(renderTab)}
            </StyledMoreTabs>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </StyledTabs>
  );
};
