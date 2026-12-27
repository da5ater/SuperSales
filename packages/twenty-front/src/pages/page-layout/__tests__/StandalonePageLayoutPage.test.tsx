import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type atom, Provider, createStore } from 'jotai';
import { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
} from 'react-router-dom';
import { AppPath } from 'twenty-shared/types';
import { ThemeProvider } from 'twenty-ui/theme-constants';

import { PageChangeEffect } from '@/app/effect-components/PageChangeEffect';
import { MAIN_CONTEXT_STORE_INSTANCE_ID } from '@/context-store/constants/MainContextStoreInstanceId';
import { contextStoreCurrentViewIdComponentState } from '@/context-store/states/contextStoreCurrentViewIdComponentState';
import { contextStoreCurrentObjectMetadataItemIdComponentState } from '@/context-store/states/contextStoreCurrentObjectMetadataItemIdComponentState';
import { useSetAtomComponentState } from '@/ui/utilities/state/jotai/hooks/useSetAtomComponentState';
import { useCommandMenuHotKeys } from '@/command-menu/hooks/useCommandMenuHotKeys';
import { CommandMenuComponentInstanceContext } from '@/command-menu/states/contexts/CommandMenuComponentInstanceContext';
import { RecordShowSidePanelOpenRecordButton } from '@/command-menu-item/components/RecordShowSidePanelOpenRecordButton';
import { recordStoreFamilyState } from '@/object-record/record-store/states/recordStoreFamilyState';
import { viewableRecordIdComponentState } from '@/side-panel/pages/record-page/states/viewableRecordIdComponentState';
import { useAtomComponentStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomComponentStateValue';
import { RecordChip } from '@/object-record/components/RecordChip';
import { useOpenRecordInSidePanel } from '@/side-panel/hooks/useOpenRecordInSidePanel';
import { useSidePanelHistory } from '@/side-panel/hooks/useSidePanelHistory';
import { useSidePanelMenu } from '@/side-panel/hooks/useSidePanelMenu';
import { sidePanelNavigationStackState } from '@/side-panel/states/sidePanelNavigationStackState';
import { useAtomStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomStateValue';
import { StandalonePageLayoutPage } from '~/pages/page-layout/StandalonePageLayoutPage';

jest.mock('@/analytics/hooks/useEventTracker', () => ({
  setSessionId: jest.fn(),
  useEventTracker: () => jest.fn(),
}));
jest.mock('~/hooks/usePageChangeEffectNavigateLocation', () => ({
  usePageChangeEffectNavigateLocation: () => undefined,
}));
jest.mock('@/object-metadata/states/objectMetadataItemsSelector', () => ({
  objectMetadataItemsSelector: {
    atom: jest.requireActual<{ atom: typeof atom }>('jotai').atom([
      { id: 'person', namePlural: 'people' },
      { id: 'wish', namePlural: 'wishes' },
      { id: 'listing', namePlural: 'listings' },
      { id: 'call', namePlural: 'calls' },
    ]),
  },
}));
jest.mock('~/pages/page-layout/StandalonePageHeader', () => ({
  StandalonePageHeader: () => null,
}));
jest.mock(
  '@/object-record/components/MainContainerLayoutWithSidePanel',
  () => ({
    MainContainerLayoutWithSidePanel: ({
      children,
    }: {
      children: React.ReactNode;
    }) => children,
  }),
);
jest.mock('@/page-layout/components/PageLayoutRenderer', () => ({
  PageLayoutRenderer: () => <MockPage />,
}));
jest.mock('@/object-record/hooks/useRecordChipData', () => ({
  useRecordChipData: ({ record }: { record: { id: string } }) => ({
    recordChipData: { name: record.id },
  }),
}));
jest.mock(
  '@/workflow/hooks/useRunWorkflowRunOpeningInSidePanelEffects',
  () => ({
    useRunWorkflowRunOpeningInSidePanelEffects: () => ({}),
  }),
);
jest.mock(
  '@/object-record/record-title-cell/hooks/useOpenNewRecordTitleCell',
  () => ({
    useOpenNewRecordTitleCell: () => ({}),
  }),
);
jest.mock('@/object-metadata/states/objectMetadataItemFamilySelector', () => ({
  objectMetadataItemFamilySelector: {
    selectorFamily: ({ objectName }: { objectName: string }) =>
      jest.requireActual<{ atom: typeof atom }>('jotai').atom({
        id: objectName,
        nameSingular: objectName,
        labelSingular: objectName,
      }),
  },
}));

const MobileContext = createContext(false);

const PanelOpenButton = ({
  pageId,
  name,
}: {
  pageId: string;
  name: string;
}) => {
  const viewableRecordId = useAtomComponentStateValue(
    viewableRecordIdComponentState,
    pageId,
  );
  return (
    viewableRecordId && (
      <CommandMenuComponentInstanceContext.Provider
        value={{ instanceId: pageId }}
      >
        <RecordShowSidePanelOpenRecordButton
          objectNameSingular={name}
          recordId={viewableRecordId}
        />
      </CommandMenuComponentInstanceContext.Provider>
    )
  );
};

const MockPage = () => {
  const mobile = useContext(MobileContext);
  const [visible, setVisible] = useState(true);
  useCommandMenuHotKeys();
  const { openRecordInSidePanel } = useOpenRecordInSidePanel();
  const { goBackFromSidePanel } = useSidePanelHistory();
  const { closeSidePanelMenu } = useSidePanelMenu();
  const sidePanelNavigationStack = useAtomStateValue(
    sidePanelNavigationStackState,
  );
  const current = sidePanelNavigationStack.at(-1);
  const openBuyer = () =>
    openRecordInSidePanel({
      objectNameSingular: 'person',
      recordId: 'buyer',
      resetNavigationStack: true,
    });
  const panel = current && (
    <div
      data-side-panel={mobile ? undefined : ''}
      data-testid={mobile ? 'command-menu' : undefined}
      data-click-outside-id={mobile ? 'command-menu' : undefined}
      key={current.pageId}
    >
      <button onClick={goBackFromSidePanel}>Panel back</button>
      <button onClick={closeSidePanelMenu}>Close all</button>
      <h2>{current.pageTitle}</h2>
      <PanelOpenButton pageId={current.pageId} name={current.pageTitle} />
      <button>After Open</button>
      {current.pageTitle === 'person' && (
        <div
          role="region"
          aria-label="Buyer"
          id="scroll-wrapper-buyer"
          style={{ overflowY: 'hidden' }}
        >
          <div data-widget-id="wishes">
            <RecordChip
              objectNameSingular="wish"
              record={{ id: 'home', __typename: 'Wish' }}
            />
            <button>Next wish</button>
            <RecordChip
              objectNameSingular="call"
              record={{ id: 'phone', __typename: 'Call' }}
            />
            <button>Next call</button>
          </div>
          <div data-widget-id="proposals">
            {['first', 'second'].map((id) => (
              <div key={id} data-selectable-id={id}>
                <RecordChip
                  objectNameSingular="listing"
                  record={{ id: 'flat', __typename: 'Listing' }}
                />
                <button>Next listing {id}</button>
              </div>
            ))}
            <RecordChip
              objectNameSingular="proposal"
              record={{ id: 'offer', __typename: 'Proposal' }}
            />
          </div>
        </div>
      )}
    </div>
  );
  return (
    <>
      <div
        id="scroll-wrapper-record-table-scroll-viewings-today"
        onScroll={(event) => setVisible(event.currentTarget.scrollTop !== 500)}
        data-widget-id="queue"
        style={{ overflowY: 'auto' }}
        role="region"
        aria-label="Queue"
      >
        <div id="record-table-viewings-today">
          {visible &&
            ['first', 'second'].map((id) => (
              <div key={id} data-selectable-id={id}>
                <RecordChip
                  objectNameSingular="person"
                  record={{ id: 'buyer', __typename: 'Person' }}
                  onClick={openBuyer}
                />
                <button>Next {id}</button>
              </div>
            ))}
          <RecordChip
            objectNameSingular="person"
            record={{ id: 'ignored', __typename: 'Person' }}
            onClick={() => undefined}
          />
          <RecordChip
            objectNameSingular="company"
            record={{ id: 'company', __typename: 'Company' }}
          />
        </div>
        <button
          onClick={() =>
            openRecordInSidePanel({
              recordId: 'viewing',
              objectNameSingular: 'viewing',
              resetNavigationStack: true,
            })
          }
        >
          Other viewing
        </button>
      </div>
      <div
        id="record-table-other-view"
        data-widget-id="other"
        data-selectable-id="other"
      >
        <RecordChip
          objectNameSingular="person"
          record={{ id: 'other', __typename: 'Person' }}
        />
      </div>
      {mobile ? createPortal(panel, document.body) : panel}
    </>
  );
};

const renderPage = ({
  mobile = false,
  initialPage = '/page/work?filter=mine#today',
  startTransition = true,
} = {}) => {
  let navigate: ReturnType<typeof useNavigate>;
  let location: ReturnType<typeof useLocation>;
  const App = () => {
    navigate = useNavigate();
    location = useLocation();
    const isIndex = useMatch(AppPath.RecordIndexPage);
    const fullRecord = useMatch(AppPath.RecordShowPage);
    const record = isIndex ? 'person' : fullRecord?.params.objectNameSingular;
    const viewId =
      new URLSearchParams(location.search).get('viewId') ?? undefined;
    const setContextStoreCurrentViewId = useSetAtomComponentState(
      contextStoreCurrentViewIdComponentState,
      MAIN_CONTEXT_STORE_INSTANCE_ID,
    );
    useEffect(
      () => setContextStoreCurrentViewId(viewId),
      [viewId, setContextStoreCurrentViewId],
    );
    const setContextStoreCurrentObjectMetadataItemId = useSetAtomComponentState(
      contextStoreCurrentObjectMetadataItemIdComponentState,
      MAIN_CONTEXT_STORE_INSTANCE_ID,
    );
    useEffect(
      () => setContextStoreCurrentObjectMetadataItemId(record),
      [record, setContextStoreCurrentObjectMetadataItemId],
    );
    return (
      <>
        <Routes>
          <Route
            path={AppPath.PageLayoutPage}
            element={<StandalonePageLayoutPage />}
          />
          <Route
            path={AppPath.RecordIndexPage}
            element={
              <>
                <Link to="?viewId=second">Switch view</Link>
                <MockPage />
              </>
            }
          />
          <Route path="/prior" element={<div>Previous</div>} />
          <Route
            path={AppPath.RecordShowPage}
            element={<div>Full record</div>}
          />
        </Routes>
        <PageChangeEffect />
      </>
    );
  };
  const user = userEvent.setup();
  const store = createStore();
  for (const [id, __typename] of [
    ['buyer', 'Person'],
    ['home', 'Wish'],
    ['phone', 'Call'],
    ['flat', 'Listing'],
  ]) {
    store.set(recordStoreFamilyState.atomFamily(id), { id, __typename });
  }
  render(
    <Provider store={store}>
      <ThemeProvider colorScheme="light">
        <MemoryRouter
          initialEntries={['/prior', initialPage]}
          future={{
            v7_relativeSplatPath: true,
            v7_startTransition: startTransition,
          }}
        >
          <MobileContext.Provider value={mobile}>
            <App />
          </MobileContext.Provider>
        </MemoryRouter>
      </ThemeProvider>
    </Provider>,
  );
  return {
    ...user,
    location: () => location,
    showBuyer: (visible: boolean) =>
      act(() => {
        store.set(
          recordStoreFamilyState.atomFamily('buyer'),
          visible ? { id: 'buyer', __typename: 'Person' } : null,
        );
      }),
    go: (delta: number) => act(() => navigate(delta)),
    escape: () =>
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' }),
  };
};

const openRecord = () => screen.getByRole('button', { name: /^Open/ });
const queue = () => screen.getByRole('region', { name: 'Queue' });
const buyer = () => screen.getByRole('region', { name: 'Buyer' });
const wish = () => screen.getByRole('link', { name: /home/ });
const openNested = async (user: ReturnType<typeof renderPage>) => {
  const opener = screen.getAllByRole('link', { name: /buyer/ })[1];
  queue().scrollTop = 106;
  await user.click(opener);
  buyer().scrollTop = 571;
  wish().focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('heading')).toHaveTextContent('wish');
  queue().scrollTop = 0;
  return opener;
};

describe('standalone record panels', () => {
  it.each(['Escape', 'Back', 'panel button'])(
    'restores one opener and its scroll per %s, including after remount',
    async (mode) => {
      const user = renderPage();
      const initial = user.location();
      const opener = await openNested(user);
      const dismiss = async () => {
        if (mode === 'Escape') user.escape();
        else if (mode === 'Back') user.go(-1);
        else await user.click(screen.getByText('Panel back'));
      };
      await dismiss();
      expect(wish()).toHaveFocus();
      expect(buyer().scrollTop).toBe(571);
      await user.tab();
      expect(screen.getByText('Next wish')).toHaveFocus();
      await dismiss();
      expect(opener).toHaveFocus();
      expect(queue().scrollTop).toBe(106);
      expect(user.location()).toEqual(initial);
      await user.tab();
      expect(screen.getByText('Next second')).toHaveFocus();
      user.go(-1);
      expect(screen.getByText('Previous')).toBeVisible();
      user.go(1);
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();
      user.go(1);
      expect(screen.getByRole('heading')).toHaveTextContent('person');
      user.go(1);
      expect(screen.getByRole('heading')).toHaveTextContent('wish');
    },
  );

  it('consumes both owned steps on full close and allows direct traversal', async () => {
    const user = renderPage();
    const initial = user.location();
    const opener = await openNested(user);
    await user.click(screen.getByText('Close all'));
    expect(opener).toHaveFocus();
    expect(user.location()).toEqual(initial);
    user.go(2);
    expect(screen.getByRole('heading')).toHaveTextContent('wish');
    user.go(-2);
    expect(opener).toHaveFocus();
  });

  it('returns to the saved offset after late buyer content settles until the user scrolls', async () => {
    const user = renderPage();
    await openNested(user);
    user.escape();
    expect(wish()).toHaveFocus();
    const panel = buyer();
    panel.scrollTop = 893;
    panel.append('Late field');
    await waitFor(() => expect(panel.scrollTop).toBe(571));

    fireEvent.wheel(panel, { deltaY: 200 });
    panel.scrollTop = 771;
    await act(async () => {
      panel.append('Another field');
    });
    expect(panel.scrollTop).toBe(771);
  });

  it('restores the same viewing after its initially focused row is replaced', async () => {
    const user = renderPage();
    const opener = await openNested(user);
    user.go(-2);
    expect(opener).toHaveFocus();
    queue().scrollTop = 500;
    fireEvent.scroll(queue());
    expect(opener).not.toBeInTheDocument();
    queue().scrollTop = 106;
    fireEvent.scroll(queue());
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: /buyer/ })[1]).toHaveFocus(),
    );
    await user.tab();
    expect(screen.getByText('Next second')).toHaveFocus();
  });

  it('restores each opener when Forward carried focus from a prior Tab', async () => {
    const user = renderPage();
    const opener = await openNested(user);
    user.go(-2);
    await user.tab();
    expect(screen.getByText('Next second')).toHaveFocus();
    user.go(1);
    user.go(1);
    expect(screen.getByText('Next second')).toHaveFocus();
    user.escape();
    expect(wish()).toHaveFocus();
    user.escape();
    expect(opener).toHaveFocus();
  });

  it('restores both levels with the mobile panel rendered through a portal', async () => {
    const user = renderPage({ mobile: true });
    const opener = await openNested(user);
    user.go(-1);
    expect(wish()).toHaveFocus();
    expect(buyer().scrollTop).toBe(571);
    user.escape();
    expect(opener).toHaveFocus();
  });

  it('reopens on direct traversal after route cleanup closes the previous panel', async () => {
    const user = renderPage();
    await openNested(user);
    user.go(-3);
    expect(screen.getByText('Previous')).toBeVisible();
    user.go(3);
    expect(screen.getByRole('heading')).toHaveTextContent('wish');
    user.go(-1);
    expect(wish()).toHaveFocus();
  });

  it.each([
    ['person', '/object/person/buyer'],
    ['wish', '/object/wish/home'],
  ])(
    'returns from the full %s record one step at a time',
    async (name, path) => {
      const user = renderPage({ startTransition: false });
      const today = user.location();
      await openNested(user);
      if (name === 'person') await user.click(screen.getByText('Panel back'));

      const panel = user.location();
      await user.click(openRecord());
      expect(user.location().pathname).toBe(path);
      expect(screen.getByText('Full record')).toBeVisible();

      user.go(-1);
      expect(user.location()).toEqual(panel);
      expect(screen.getByRole('heading')).toHaveTextContent(name);
      await waitFor(() => expect(openRecord()).toHaveFocus());
      await user.tab();
      expect(screen.getByText('After Open')).toHaveFocus();
      user.go(1);
      expect(user.location().pathname).toBe(path);
      expect(screen.getByText('Full record')).toBeVisible();

      user.go(-1);
      if (name === 'wish') {
        user.go(-1);
        expect(wish()).toHaveFocus();
      }
      user.go(-1);
      expect(user.location()).toEqual(today);
      expect(screen.getAllByRole('link', { name: /buyer/ })[1]).toHaveFocus();
      await user.tab();
      expect(screen.getByText('Next second')).toHaveFocus();
    },
  );

  it('keeps a user-selected control when a mobile record loads after Back', async () => {
    const user = renderPage({ mobile: true, startTransition: false });
    await user.click(screen.getAllByRole('link', { name: /buyer/ })[1]);
    await user.click(openRecord());
    user.showBuyer(false);
    user.go(-1);
    const next = screen.getByText('After Open');
    await user.click(next);
    user.showBuyer(true);
    expect(openRecord()).toBeVisible();
    expect(next).toHaveFocus();
  });

  it('does not refocus Open after returning from a child panel', async () => {
    const user = renderPage({ startTransition: false });
    await user.click(screen.getAllByRole('link', { name: /buyer/ })[1]);
    await user.click(openRecord());
    user.go(-1);
    await waitFor(() => expect(openRecord()).toHaveFocus());
    act(() => wish().focus());
    await user.keyboard('{Enter}');
    user.go(-1);
    expect(wish()).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Next wish')).toHaveFocus();
  });

  it('still closes an index panel when the saved view changes', async () => {
    const user = renderPage({ initialPage: '/objects/people?viewId=first' });
    await user.click(screen.getAllByRole('link', { name: /buyer/ })[1]);
    expect(buyer()).toBeVisible();
    await user.click(screen.getByText('Switch view'));
    expect(user.location().search).toBe('?viewId=second');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('releases its entries when a different viewing replaces the stack', async () => {
    const user = renderPage();
    const initial = user.location();
    const opener = await openNested(user);
    await user.click(screen.getByText('Other viewing'));
    expect(screen.getByRole('heading')).toHaveTextContent('viewing');
    expect(user.location()).toEqual(initial);
    user.escape();
    expect(opener).not.toHaveFocus();
    expect(user.location()).toEqual(initial);
    user.go(-1);
    expect(screen.getByText('Previous')).toBeVisible();
  });

  it('restores the viewing table before waiting for a virtual row', async () => {
    const user = renderPage();
    await openNested(user);
    queue().scrollTop = 500;
    fireEvent.scroll(queue());
    expect(
      screen.queryByRole('link', { name: /buyer/ }),
    ).not.toBeInTheDocument();
    user.go(-2);
    expect(queue().scrollTop).toBe(106);
    fireEvent.scroll(queue());
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: /buyer/ })[1]).toHaveFocus(),
    );
  });

  it.each([
    ['call', 'phone', 'Next call'],
    ['listing', 'flat', 'Next listing second'],
  ])(
    'returns to the exact buyer link after opening a %s',
    async (name, id, next) => {
      const user = renderPage({ startTransition: false });
      const opener = screen.getAllByRole('link', { name: /buyer/ })[1];
      await user.click(opener);
      const buyerEntry = user.location();
      const link = () =>
        screen.getAllByRole('link', { name: new RegExp(id) })[
          name === 'listing' ? 1 : 0
        ];
      buyer().scrollTop = 433;
      link().focus();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('heading')).toHaveTextContent(name);

      user.go(-1);
      expect(user.location()).toEqual(buyerEntry);
      expect(link()).toHaveFocus();
      expect(buyer().scrollTop).toBe(433);
      await user.tab();
      expect(screen.getByText(next)).toHaveFocus();

      user.go(1);
      expect(screen.getByRole('heading')).toHaveTextContent(name);
      await user.click(openRecord());
      expect(user.location().pathname).toBe(`/object/${name}/${id}`);
      user.go(-1);
      expect(screen.getByRole('heading')).toHaveTextContent(name);
      await waitFor(() => expect(openRecord()).toHaveFocus());
      user.escape();
      expect(user.location()).toEqual(buyerEntry);
      expect(link()).toHaveFocus();
      user.go(-1);
      expect(screen.getAllByRole('link', { name: /buyer/ })[1]).toHaveFocus();
    },
  );

  it('restores the matching proposal row in a mobile buyer panel', async () => {
    const user = renderPage({ mobile: true });
    await user.click(screen.getAllByRole('link', { name: /buyer/ })[1]);
    const listing = () => screen.getAllByRole('link', { name: /flat/ })[1];
    listing().focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading')).toHaveTextContent('listing');
    await user.click(screen.getByText('Panel back'));
    expect(listing()).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Next listing second')).toHaveFocus();
  });

  it('closes a nested proposal when Back leaves its buyer and tracks the next wish after Forward', async () => {
    const user = renderPage();
    const initial = user.location();
    const opener = screen.getAllByRole('link', { name: /buyer/ })[1];
    await user.click(opener);
    const buyerEntry = user.location();
    screen.getByRole('link', { name: /offer/ }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading')).toHaveTextContent('proposal');
    expect(user.location()).toEqual(buyerEntry);

    user.go(-1);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(user.location()).toEqual(initial);
    expect(opener).toHaveFocus();

    user.go(1);
    expect(screen.getByRole('heading')).toHaveTextContent('person');
    wish().focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading')).toHaveTextContent('wish');
    user.go(-1);
    expect(user.location()).toEqual(buyerEntry);
    expect(wish()).toHaveFocus();
  });

  it('lets an unrelated nested proposal use the original panel stack', async () => {
    const user = renderPage();
    const opener = screen.getAllByRole('link', { name: /buyer/ })[1];
    await user.click(opener);
    const entry = user.location();
    screen.getByRole('link', { name: /offer/ }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading')).toHaveTextContent('proposal');
    expect(user.location()).toEqual(entry);
    user.escape();
    expect(screen.getByRole('heading')).toHaveTextContent('person');
    expect(user.location()).toEqual(entry);
    user.go(-1);
    expect(opener).toHaveFocus();
  });

  it('respects focus moved outside the panel while dismissing', async () => {
    const user = renderPage();
    await openNested(user);
    const outside = screen.getByText('Next first');
    outside.focus();
    user.escape();
    expect(outside).toHaveFocus();
    user.escape();
    expect(outside).toHaveFocus();
  });

  it('leaves ignored and unrelated chips outside browser history', async () => {
    const user = renderPage();
    const initial = user.location();
    await user.click(screen.getByRole('link', { name: /ignored/ }));
    expect(user.location()).toEqual(initial);
    await user.click(screen.getByRole('link', { name: /other/ }));
    expect(screen.getByRole('heading')).toHaveTextContent('person');
    expect(user.location()).toEqual(initial);
    user.escape();
    await user.click(screen.getByRole('link', { name: /company/ }));
    expect(screen.getByRole('heading')).toHaveTextContent('company');
    expect(user.location()).toEqual(initial);
    user.escape();
    expect(user.location()).toEqual(initial);
  });
});
