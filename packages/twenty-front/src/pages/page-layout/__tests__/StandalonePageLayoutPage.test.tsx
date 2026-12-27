import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider, createStore } from 'jotai';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AppPath } from 'twenty-shared/types';
import { ThemeProvider } from 'twenty-ui/theme-constants';

import { useCommandMenuHotKeys } from '@/command-menu/hooks/useCommandMenuHotKeys';
import { RecordChip } from '@/object-record/components/RecordChip';
import { useOpenRecordInSidePanel } from '@/side-panel/hooks/useOpenRecordInSidePanel';
import { useSidePanelHistory } from '@/side-panel/hooks/useSidePanelHistory';
import { useSidePanelMenu } from '@/side-panel/hooks/useSidePanelMenu';
import { sidePanelNavigationStackState } from '@/side-panel/states/sidePanelNavigationStackState';
import { useAtomStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomStateValue';
import { StandalonePageLayoutPage } from '~/pages/page-layout/StandalonePageLayoutPage';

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
      jest.requireActual<typeof import('jotai')>('jotai').atom({
        id: objectName,
        nameSingular: objectName,
        labelSingular: objectName,
      }),
  },
}));

const MockPage = () => {
  useCommandMenuHotKeys();
  const { openRecordInSidePanel } = useOpenRecordInSidePanel();
  const { goBackFromSidePanel } = useSidePanelHistory();
  const { closeSidePanelMenu } = useSidePanelMenu();
  const stack = useAtomStateValue(sidePanelNavigationStackState);
  const current = stack.at(-1);
  const openBuyer = () =>
    openRecordInSidePanel({
      objectNameSingular: 'person',
      recordId: 'buyer',
      resetNavigationStack: true,
    });
  return (
    <>
      <div
        id="record-table-viewings-today"
        data-widget-id="queue"
        style={{ overflowY: 'auto' }}
        role="region"
        aria-label="Queue"
      >
        {['first', 'second'].map((id) => (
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
      {current && (
        <div data-side-panel="" key={current.pageId}>
          <button onClick={goBackFromSidePanel}>Panel back</button>
          <button onClick={closeSidePanelMenu}>Close all</button>
          <h2>{current.pageTitle}</h2>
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
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};

const renderPage = () => {
  let navigate: ReturnType<typeof useNavigate>;
  let location: ReturnType<typeof useLocation>;
  const App = () => {
    navigate = useNavigate();
    location = useLocation();
    return (
      <Routes>
        <Route
          path={AppPath.PageLayoutPage}
          element={<StandalonePageLayoutPage />}
        />
        <Route path="/prior" element={<div>Previous</div>} />
      </Routes>
    );
  };
  const user = userEvent.setup();
  render(
    <Provider store={createStore()}>
      <ThemeProvider colorScheme="light">
        <MemoryRouter
          initialEntries={['/prior', '/page/work?filter=mine#today']}
          future={{ v7_relativeSplatPath: true, v7_startTransition: true }}
        >
          <App />
        </MemoryRouter>
      </ThemeProvider>
    </Provider>,
  );
  return {
    ...user,
    location: () => location,
    go: (delta: number) => act(() => navigate(delta)),
    escape: () =>
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' }),
  };
};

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

  it('lets an unrelated nested call use the original panel stack', async () => {
    const user = renderPage();
    const opener = screen.getAllByRole('link', { name: /buyer/ })[1];
    await user.click(opener);
    const entry = user.location();
    screen.getByRole('link', { name: /phone/ }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading')).toHaveTextContent('call');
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
