import { useCommandMenuHotKeys } from '@/command-menu/hooks/useCommandMenuHotKeys';
import { sidePanelSubPageStackComponentState } from '@/side-panel/states/sidePanelSubPageStackComponentState';
import { SidePanelSubPages } from '@/side-panel/types/SidePanelSubPages';
import { fireEvent, renderHook } from '@testing-library/react';
import { Provider as JotaiProvider } from 'jotai';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { useSidePanelMenu } from '@/side-panel/hooks/useSidePanelMenu';
import { useSidePanelCloseAnimationCompleteCleanup } from '@/side-panel/hooks/useSidePanelCloseAnimationCompleteCleanup';
import { useSidePanelHistory } from '@/side-panel/hooks/useSidePanelHistory';
import { sidePanelNavigationStackState } from '@/side-panel/states/sidePanelNavigationStackState';
import { sidePanelPageInfoState } from '@/side-panel/states/sidePanelPageInfoState';
import { sidePanelPageState } from '@/side-panel/states/sidePanelPageState';
import { isSidePanelOpenedState } from '@/side-panel/states/isSidePanelOpenedState';
import { jotaiStore } from '@/ui/utilities/state/jotai/jotaiStore';
import { SidePanelPages } from 'twenty-shared/types';
import { IconList, IconSearch } from 'twenty-ui/display';

const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <JotaiProvider store={jotaiStore}>
    <MemoryRouter>{children}</MemoryRouter>
  </JotaiProvider>
);

const renderHooks = () => {
  const { result } = renderHook(
    () => {
      const commandMenu = useSidePanelMenu();
      const commandMenuHistory = useSidePanelHistory();
      const sidePanelCloseAnimationCompleteCleanup =
        useSidePanelCloseAnimationCompleteCleanup();

      return {
        commandMenu,
        commandMenuHistory,
        sidePanelCloseAnimationCompleteCleanup,
      };
    },
    {
      wrapper: Wrapper,
    },
  );
  return { result };
};

describe('useSidePanelHistory', () => {
  it('dismisses one nested subpage per Escape before closing the panel', () => {
    const { result } = renderHooks();
    renderHook(useCommandMenuHotKeys, { wrapper: Wrapper });
    const pageId = 'nested';
    const stack = sidePanelSubPageStackComponentState.atomFamily({
      instanceId: pageId,
    });
    const fields = {
      id: 'fields',
      title: 'Fields',
      subPage: SidePanelSubPages.PageLayoutFieldsLayout,
    };

    act(() => {
      result.current.commandMenu.navigateSidePanelMenu({
        page: SidePanelPages.ViewRecord,
        pageTitle: 'Listing',
        pageIcon: IconList,
        pageId,
      });
      jotaiStore.set(stack, [
        fields,
        {
          id: 'relation',
          title: 'Relation',
          subPage: SidePanelSubPages.PageLayoutFieldRelationTableFields,
        },
      ]);
    });

    const escape = () =>
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    escape();
    expect(jotaiStore.get(stack)).toEqual([fields]);
    escape();
    expect(jotaiStore.get(stack)).toEqual([]);
    expect(jotaiStore.get(isSidePanelOpenedState.atom)).toBe(true);
    escape();
    expect(jotaiStore.get(isSidePanelOpenedState.atom)).toBe(false);
    act(() => {
      result.current.sidePanelCloseAnimationCompleteCleanup.sidePanelCloseAnimationCompleteCleanup();
    });
  });

  it('should go back from a page', () => {
    const { result } = renderHooks();

    act(() => {
      result.current.commandMenu.navigateSidePanelMenu({
        page: SidePanelPages.SearchRecords,
        pageTitle: 'Search',
        pageIcon: IconSearch,
        pageId: '1',
      });
    });

    act(() => {
      result.current.commandMenu.navigateSidePanelMenu({
        page: SidePanelPages.ViewRecord,
        pageTitle: 'Company',
        pageIcon: IconList,
        pageId: '2',
      });
    });

    expect(jotaiStore.get(sidePanelNavigationStackState.atom)).toEqual([
      {
        page: SidePanelPages.SearchRecords,
        pageTitle: 'Search',
        pageIcon: IconSearch,
        pageId: '1',
      },
      {
        page: SidePanelPages.ViewRecord,
        pageTitle: 'Company',
        pageIcon: IconList,
        pageId: '2',
      },
    ]);

    act(() => {
      result.current.commandMenuHistory.goBackFromSidePanel();
    });

    expect(jotaiStore.get(sidePanelNavigationStackState.atom)).toEqual([
      {
        page: SidePanelPages.SearchRecords,
        pageTitle: 'Search',
        pageIcon: IconSearch,
        pageId: '1',
      },
    ]);
    expect(jotaiStore.get(sidePanelPageState.atom)).toBe(
      SidePanelPages.SearchRecords,
    );
    expect(jotaiStore.get(sidePanelPageInfoState.atom)).toEqual({
      title: 'Search',
      Icon: IconSearch,
      instanceId: '1',
    });

    act(() => {
      result.current.commandMenuHistory.goBackFromSidePanel();
    });

    expect(jotaiStore.get(sidePanelNavigationStackState.atom)).toEqual([]);

    act(() => {
      result.current.sidePanelCloseAnimationCompleteCleanup.sidePanelCloseAnimationCompleteCleanup();
    });
    expect(jotaiStore.get(sidePanelPageState.atom)).toBe(
      SidePanelPages.CommandMenuDisplay,
    );
    expect(jotaiStore.get(sidePanelPageInfoState.atom)).toEqual({
      title: undefined,
      instanceId: '',
      Icon: undefined,
    });
    expect(jotaiStore.get(isSidePanelOpenedState.atom)).toBe(false);
  });

  it('should clear navigation stack immediately when closeSidePanelMenu is called', () => {
    const { result } = renderHooks();

    act(() => {
      result.current.commandMenu.navigateSidePanelMenu({
        page: SidePanelPages.ViewRecord,
        pageTitle: 'Company',
        pageIcon: IconList,
        pageId: '1',
      });
    });

    expect(jotaiStore.get(sidePanelNavigationStackState.atom)).toEqual([
      {
        page: SidePanelPages.ViewRecord,
        pageTitle: 'Company',
        pageIcon: IconList,
        pageId: '1',
      },
    ]);

    act(() => {
      result.current.commandMenu.closeSidePanelMenu();
    });

    expect(jotaiStore.get(sidePanelNavigationStackState.atom)).toEqual([]);
  });

  it('should navigate to a page in history', () => {
    const { result } = renderHooks();

    act(() => {
      result.current.commandMenu.navigateSidePanelMenu({
        page: SidePanelPages.SearchRecords,
        pageTitle: 'Search',
        pageIcon: IconSearch,
        pageId: '1',
      });
    });

    act(() => {
      result.current.commandMenuHistory.navigateSidePanelHistory(0);
    });

    expect(jotaiStore.get(sidePanelPageState.atom)).toBe(
      SidePanelPages.SearchRecords,
    );
    expect(jotaiStore.get(sidePanelPageInfoState.atom)).toEqual({
      title: 'Search',
      Icon: IconSearch,
      instanceId: '1',
    });
  });
});
