import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { type ReactNode } from 'react';
import {
  BrowserRouter,
  MemoryRouter,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { ThemeProvider } from 'twenty-ui/theme-constants';

import { RecordFieldsScopeContextProvider } from '@/object-record/record-field-list/contexts/RecordFieldsScopeContext';
import { currentWorkspaceMemberState } from '@/auth/states/currentWorkspaceMemberState';
import { recordStoreFamilyState } from '@/object-record/record-store/states/recordStoreFamilyState';
import { FieldWidgetRelationEditAction } from '@/page-layout/widgets/field/components/FieldWidgetRelationEditAction';
import { getScrollWrapperInstanceIdFromPageLayoutId } from '@/page-layout/utils/getScrollWrapperInstanceIdFromPageLayoutId';
import { ScrollWrapper } from '@/ui/utilities/scroll/components/ScrollWrapper';
import { LayoutRenderingProvider } from '@/ui/layout/contexts/LayoutRenderingContext';
import {
  FieldMetadataType,
  PageLayoutType,
  RelationType,
} from '~/generated-metadata/graphql';

import { mockedWorkspaceMemberData } from '~/testing/mock-data/users';

const person = {
  id: 'person',
  nameSingular: 'person',
  fields: [
    { id: 'seller', name: 'sellFirstLead' },
    { id: 'buyers', name: 'buyers' },
  ],
};
const persistField = jest.fn();
const createNewRecordAndOpenSidePanel = jest.fn();
let client: ApolloClient;

const results = (...names: string[]) => ({
  data: {
    search: {
      pageInfo: { hasNextPage: false, endCursor: null },
      edges: names.map((label) => ({
        cursor: label,
        node: {
          recordId: label.toLowerCase(),
          label,
          objectNameSingular: 'person',
          objectLabelSingular: 'Person',
          imageUrl: null,
          tsRank: 1,
          tsRankCD: 1,
        },
      })),
    },
  },
});

jest.mock('@/object-metadata/hooks/useApolloCoreClient', () => ({
  useApolloCoreClient: () => client,
}));
jest.mock('@/object-metadata/hooks/useDoObjectMetadataItemsExist', () => ({
  useDoObjectMetadataItemsExist: () => true,
}));
jest.mock('@/apollo/hooks/useSnackBarOnQueryError', () => ({
  useSnackBarOnQueryError: jest.fn(),
}));

jest.mock('@/object-metadata/hooks/useObjectMetadataItems', () => ({
  useObjectMetadataItems: () => ({ objectMetadataItems: [person] }),
}));
jest.mock('@/object-metadata/hooks/useObjectMetadataItem', () => ({
  useObjectMetadataItem: () => ({ objectMetadataItem: person }),
}));
jest.mock('@/object-record/hooks/useObjectPermissions', () => ({
  useObjectPermissions: () => ({
    objectPermissionsByObjectMetadataId: {
      person: { canUpdateObjectRecords: true },
    },
  }),
}));
jest.mock('@/object-record/read-only/hooks/useIsRecordReadOnly', () => ({
  useIsRecordReadOnly: () => false,
}));
jest.mock('@/object-record/record-field/ui/hooks/usePersistField', () => ({
  usePersistField: () => persistField,
}));
jest.mock(
  '@/object-record/record-field/ui/meta-types/input/hooks/useAddNewRecordAndOpenSidePanel',
  () => ({
    useAddNewRecordAndOpenSidePanel: () => ({
      createNewRecordAndOpenSidePanel,
    }),
  }),
);
jest.mock(
  '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailMorphRelationSectionDropdown',
  () => ({ RecordDetailMorphRelationSectionDropdown: () => null }),
);
jest.mock(
  '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailRelationSectionDropdownToMany',
  () => ({ RecordDetailRelationSectionDropdownToMany: () => null }),
);

const sellerField = {
  fieldMetadataId: 'seller',
  type: FieldMetadataType.RELATION,
  label: 'Seller',
  iconName: 'IconUser',
  metadata: {
    fieldName: 'sellFirstLead',
    objectMetadataNameSingular: 'person',
    relationType: RelationType.MANY_TO_ONE,
    relationFieldMetadataId: 'buyers',
    relationObjectMetadataId: 'person',
    relationObjectMetadataNameSingular: 'person',
    relationObjectMetadataNamePlural: 'people',
  },
};

const buyer = {
  pathname: '/object/person/second',
  search: '?view=recent',
  hash: '#overview',
  state: { draft: 'unsaved' },
};

const renderSellerPickers = (
  search: (
    query: string,
    selected: boolean,
  ) => Observable<ApolloLink.Result> = (_, selected) =>
    of(selected ? results() : results('Ali')),
  {
    history = 'prior',
    isInSidePanel = false,
  }: {
    history?: 'prior' | 'fresh' | 'browser';
    isInSidePanel?: boolean;
  } = {},
) => {
  client = new ApolloClient({
    cache: new InMemoryCache(),
    link: new ApolloLink(({ variables }) =>
      search(variables.searchInput, Boolean(variables.filter.id)),
    ),
  });
  persistField.mockClear();
  createNewRecordAndOpenSidePanel.mockClear();
  const user = userEvent.setup();
  const store = createStore();

  store.set(recordStoreFamilyState.atomFamily('first'), {
    __typename: 'Person',
    id: 'first',
    sellFirstLead: { id: 'old-seller' },
  });
  store.set(currentWorkspaceMemberState.atom, mockedWorkspaceMemberData);

  const cards = (key: string) => (
    <Provider key={key} store={store}>
      <ThemeProvider colorScheme="light">
        <I18nProvider i18n={i18n}>
          <RecordFieldsScopeContextProvider value={{ scopeInstanceId: 'card' }}>
            {['first', 'second'].map((recordId) => (
              <FieldWidgetRelationEditAction
                key={recordId}
                recordId={recordId}
                fieldDefinition={sellerField}
              />
            ))}
          </RecordFieldsScopeContextProvider>
          <button type="button">Next</button>
        </I18nProvider>
      </ThemeProvider>
    </Provider>
  );

  let location: ReturnType<typeof useLocation>;
  let navigate: ReturnType<typeof useNavigate>;

  const BuyerPage = ({ children }: { children: ReactNode }) => {
    location = useLocation();
    navigate = useNavigate();

    if (location.pathname === '/objects/people') {
      return <main>People</main>;
    }

    return (
      <div aria-label="Buyer" role="region" style={{ overflowY: 'auto' }}>
        <LayoutRenderingProvider
          value={{
            isInSidePanel,
            layoutType: PageLayoutType.RECORD_PAGE,
            targetRecordIdentifier: {
              id: 'second',
              targetObjectNameSingular: 'person',
            },
          }}
        >
          <style>{`
            .buyer-scroll { overflow-y: hidden; }
            .buyer-scroll.scroll-wrapper-y-enabled { overflow-y: auto; }
          `}</style>
          <ScrollWrapper
            className="buyer-scroll"
            componentInstanceId={getScrollWrapperInstanceIdFromPageLayoutId(
              'buyer',
            )}
            defaultEnableXScroll={false}
          >
            {children}
          </ScrollWrapper>
        </LayoutRenderingProvider>
        <button type="button" onMouseDown={() => navigate('#activity')}>
          Activity
        </button>
      </div>
    );
  };

  const page = (key: string) => {
    const content = <BuyerPage>{cards(key)}</BuyerPage>;
    const future = { v7_relativeSplatPath: true, v7_startTransition: true };

    return history === 'browser' ? (
      <BrowserRouter future={future}>{content}</BrowserRouter>
    ) : (
      <MemoryRouter
        future={future}
        initialEntries={
          history === 'prior' ? ['/objects/people', buyer] : [buyer]
        }
      >
        {content}
      </MemoryRouter>
    );
  };

  const { rerender } = render(page('initial'));
  if (history === 'browser') {
    act(() => navigate(buyer.pathname, { replace: true }));
  }

  return {
    ...user,
    remount: () => rerender(page('remounted')),
    location: () => location,
    jump: (delta: number) => act(() => navigate(delta)),
    back: () => act(() => navigate(-1)),
    forward: () => act(() => navigate(1)),
  };
};

describe('seller picker', () => {
  it.each(['prior', 'fresh'] as const)(
    'dismisses only the picker on Back and reopens it on Forward (history: %s)',
    async (history) => {
      const user = renderSellerPickers(undefined, { history });
      const opener = screen.getByText('Choose seller').closest('button');
      const region = screen.getByRole('region', { name: 'Buyer' });
      const original = user.location();

      region.scrollTop = 211;
      region.scrollLeft = -27;
      await user.click(screen.getByText('Choose seller'));
      await user.keyboard('Ali');
      expect(user.location()).toMatchObject(buyer);
      region.scrollTop = 7;
      region.scrollLeft = 0;
      user.back();
      expect(user.location()).toEqual(original);
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      expect(region.scrollTop).toBe(211);
      expect(region.scrollLeft).toBe(-27);
      expect(persistField).not.toHaveBeenCalled();

      if (history === 'prior') {
        user.back();
        expect(screen.getByText('People')).toBeVisible();
        expect(region).not.toBeInTheDocument();
        user.forward();
        expect(user.location()).toEqual(original);
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      }

      const buyerPage = screen.getByRole('region', { name: 'Buyer' });
      user.forward();
      expect(screen.getByRole('textbox')).toHaveFocus();
      expect(screen.getByRole('textbox')).toHaveValue('');
      expect(buyerPage.scrollTop).toBe(211);
      expect(buyerPage.scrollLeft).toBe(-27);
      user.back();
      expect(buyerPage.scrollTop).toBe(211);
      expect(screen.getByText('Choose seller').closest('button')).toHaveFocus();
      expect(user.location()).toEqual(original);
    },
  );

  it('restores the initially hidden page wrapper on a direct history jump into the picker', async () => {
    const user = renderSellerPickers();
    const page = () =>
      screen
        .getByText('Choose seller')
        .closest<HTMLElement>('[id^="scroll-wrapper-"]')!;
    const original = page();

    expect(getComputedStyle(original).overflowY).toBe('auto');
    original.scrollTop = 759;
    await user.click(screen.getByText('Choose seller'));
    user.jump(-2);
    expect(screen.getByText('People')).toBeVisible();
    expect(original).not.toBeInTheDocument();

    user.jump(2);
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(page().scrollTop).toBe(759);
    user.back();
    expect(screen.getByText('Choose seller').closest('button')).toHaveFocus();
    expect(page().scrollTop).toBe(759);
  });

  it('keeps the button visible within a resized buyer on Forward', async () => {
    const user = renderSellerPickers();
    const region = screen.getByRole('region', { name: 'Buyer' });
    const button = screen.getByText('Choose seller').closest('button')!;

    await user.click(button);
    user.back();
    jest.spyOn(region, 'getBoundingClientRect').mockReturnValue({
      ...region.getBoundingClientRect(),
      top: 50,
      bottom: 400,
    });
    jest.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      ...button.getBoundingClientRect(),
      top: 450,
      bottom: 482,
    });

    user.forward();
    expect(region.scrollTop).toBe(82);
    user.back();
    expect(button).toHaveFocus();
  });

  it('reopens when the trigger is pressed before browser Back settles', async () => {
    const user = renderSellerPickers(undefined, { history: 'browser' });
    const trigger = screen.getByText('Choose seller');

    const buyerKey = user.location().key;
    await user.click(trigger);
    const pickerKey = user.location().key;
    expect(pickerKey).not.toEqual(buyerKey);
    fireEvent.keyDown(screen.getByRole('textbox'), {
      key: 'Escape',
      code: 'Escape',
    });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(await screen.findByRole('textbox')).toHaveFocus();
    expect(user.location().key).toEqual(pickerKey);
  });

  it.each([
    { isInSidePanel: true, name: 'Choose seller' },
    { isInSidePanel: false, name: 'Change seller' },
  ])(
    'keeps Escape local for $name outside the routed buyer (side panel: $isInSidePanel)',
    async ({ isInSidePanel, name }) => {
      const user = renderSellerPickers(undefined, { isInSidePanel });
      const original = user.location();
      const trigger = screen.getByText(name);

      await user.click(trigger);
      expect(screen.getByRole('textbox')).toHaveFocus();
      expect(user.location()).toEqual(original);
      await user.keyboard('{Escape}');
      expect(trigger.closest('button')).toHaveFocus();
      user.back();
      expect(screen.getByText('People')).toBeVisible();
    },
  );

  it('does not strand Forward on an invisible picker while saving', async () => {
    const user = renderSellerPickers();
    const original = user.location();
    const pending = new Subject<void>();
    persistField.mockReturnValueOnce(firstValueFrom(pending));

    await user.click(screen.getByText('Choose seller'));
    await user.click(await screen.findByText('Ali'));
    expect(user.location()).toEqual(original);
    expect(screen.getByText('Saving…')).toBeVisible();

    user.forward();
    expect(user.location()).toEqual(original);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    user.back();
    expect(screen.getByText('People')).toBeVisible();
    user.forward();
    expect(user.location()).toEqual(original);
    await act(async () => pending.next());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    user.forward();
    expect(screen.getByRole('textbox')).toHaveFocus();
    user.back();
    expect(user.location()).toEqual(original);
    expect(persistField).toHaveBeenCalledTimes(1);
  });

  it('consumes only the current entry on each explicit dismissal', async () => {
    const user = renderSellerPickers();
    const original = user.location();

    await user.click(screen.getByText('Choose seller'));
    await user.keyboard('{Escape}');
    expect(user.location()).toEqual(original);
    await user.keyboard('{Enter}');
    user.remount();
    expect(screen.getByRole('textbox')).toBeVisible();
    await user.click(screen.getByText('Next'));
    expect(user.location()).toEqual(original);
    await user.click(screen.getByText('Choose seller'));
    await user.click(await screen.findByText('Ali'));
    expect(user.location()).toEqual(original);
    user.back();
    expect(screen.getByText('People')).toBeVisible();
    user.forward();
    user.forward();
    expect(screen.getByRole('textbox')).toHaveFocus();
    user.back();
    expect(screen.getByText('Choose seller').closest('button')).toHaveFocus();
    expect(persistField).toHaveBeenCalledTimes(1);
  });

  it('keeps a tab navigation that starts during an outside click', async () => {
    const user = renderSellerPickers();
    await user.click(screen.getByText('Choose seller'));
    await user.click(screen.getByText('Activity'));

    expect(user.location().hash).toBe('#activity');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    user.back();
    expect(user.location()).toMatchObject(buyer);
    expect(screen.getByRole('textbox')).toHaveFocus();
    user.forward();
    expect(user.location().hash).toBe('#activity');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('returns focus to the opening button on Escape and reopens with a clean search', async () => {
    const user = renderSellerPickers();
    const opener = screen.getByText('Choose seller').closest('button');

    await user.tab();
    await user.tab();
    expect(opener).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.keyboard('Ali{Escape}');

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(persistField).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(screen.getByRole('textbox')).toHaveValue('');
    await user.keyboard('{Escape}');
    await user.tab();
    expect(screen.getByText('Next')).toHaveFocus();
  });

  it('returns focus after changing the seller and saves the selected person once', async () => {
    const user = renderSellerPickers();
    const opener = screen.getByText('Change seller').closest('button');

    await user.click(screen.getByText('Change seller'));
    await user.click(await screen.findByText('Ali'));

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(persistField).toHaveBeenCalledTimes(1);
    expect(persistField).toHaveBeenCalledWith({
      recordId: 'first',
      fieldDefinition: sellerField,
      valueToPersist: { id: 'ali' },
    });
    expect(opener).toHaveFocus();
  });

  it('blocks duplicate edits for the pending buyer across remounts and unlocks after saving', async () => {
    const user = renderSellerPickers();
    const pending = new Subject<void>();
    persistField.mockReturnValueOnce(firstValueFrom(pending));
    const opener = screen.getByText('Choose seller').closest('button');

    await user.click(screen.getByText('Choose seller'));
    await user.click(await screen.findByText('Ali'));
    expect(opener).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    user.remount();
    await user.click(screen.getByText('Saving…'));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByText('Change seller'));
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(persistField).toHaveBeenCalledTimes(1);

    await act(async () => pending.next());
    await user.click(screen.getByText('Choose seller'));
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('allows retrying a failed save without moving focus away from the buyer', async () => {
    const user = renderSellerPickers();
    const pending = new Subject<void>();
    persistField.mockReturnValueOnce(firstValueFrom(pending));
    const opener = screen.getByText('Choose seller').closest('button');

    await user.click(screen.getByText('Choose seller'));
    await user.click(await screen.findByText('Ali'));
    expect(screen.getByText('Saving…')).toBeVisible();
    await act(async () => pending.error(new Error('Offline')));
    const alert = screen.getByRole('alert');
    fireEvent.click(alert);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(alert.parentElement!);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(alert).toHaveTextContent('Could not confirm save');
    expect(opener).toHaveFocus();

    await user.keyboard('{Enter}');
    await user.click(await screen.findByText('Ali'));
    expect(persistField).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('guards Add New while creating and linking a seller after an unconfirmed save', async () => {
    const user = renderSellerPickers();
    const pending = new Subject<string>();
    persistField.mockRejectedValueOnce(new Error('Offline'));
    createNewRecordAndOpenSidePanel.mockReturnValueOnce(
      firstValueFrom(pending),
    );

    await user.click(screen.getByText('Choose seller'));
    await user.click(await screen.findByText('Ali'));
    expect(await screen.findByRole('alert')).toBeVisible();

    await user.keyboard('{Enter}Mona');
    await user.click(await screen.findByText('Add New'));
    expect(createNewRecordAndOpenSidePanel).toHaveBeenCalledWith('Mona');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Saving…')).toBeVisible();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    await act(async () => pending.error(new Error('Offline')));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not confirm save',
    );
    createNewRecordAndOpenSidePanel.mockResolvedValueOnce('new-seller');
    await user.keyboard('{Enter}');
    await user.click(await screen.findByText('Add New'));
    expect(createNewRecordAndOpenSidePanel).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Saving…')).not.toBeInTheDocument();
    expect(persistField).toHaveBeenCalledTimes(1);
  });

  it('leaves focus on the control clicked outside the picker', async () => {
    const user = renderSellerPickers();
    const next = screen.getByText('Next');

    await user.click(screen.getByText('Change seller'));
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.click(next);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(next).toHaveFocus();
  });

  it('keeps the query and keyboard focus through failed retries and recovery', async () => {
    const attempts = [0, 1, 2].map(() => new Subject<ApolloLink.Result>());
    const [first, retry, success] = attempts;
    const user = renderSellerPickers((query) =>
      query === 'Ali' ? attempts.shift()! : of(results('Old')),
    );

    await user.click(screen.getByText('Choose seller'));
    const input = screen.getByRole('textbox');
    await screen.findByText('Old');
    fireEvent.change(input, { target: { value: 'Ali' } });
    expect(screen.getByRole('status')).toHaveTextContent('Searching');
    expect(screen.queryByText('Old')).not.toBeInTheDocument();
    expect(screen.queryByText('Add New')).not.toBeInTheDocument();

    for (const request of [first, retry]) {
      await act(async () => request.error(new Error('Offline')));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not load sellers',
      );
      expect(screen.queryByText('No records found')).not.toBeInTheDocument();
      expect(screen.queryByText('Add New')).not.toBeInTheDocument();
      await user.keyboard('{Enter}');
      expect(persistField).not.toHaveBeenCalled();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(input).toHaveFocus();
      expect(input).toHaveValue('Ali');
      expect(screen.getByRole('status')).toHaveTextContent('Searching');
    }

    await act(async () => {
      success.next(results('Ali'));
      success.complete();
    });
    expect(await screen.findByText('Ali')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Ali');
    expect(screen.getByText('Add New')).toBeVisible();
  });

  it('ignores an older search completing after a genuine empty result', async () => {
    const old = new Subject<ApolloLink.Result>();
    const user = renderSellerPickers((query) =>
      query === 'A' ? old : of(results()),
    );
    await user.click(screen.getByText('Choose seller'));
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'A' } });
    fireEvent.change(input, { target: { value: 'Ab' } });
    await screen.findByText('No records found');
    await act(async () => {
      old.next(results('Ali'));
      old.complete();
    });
    expect(input).toHaveValue('Ab');
    expect(screen.getByText('No records found')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Ali')).not.toBeInTheDocument();
  });

  it('retries a failed selected seller match without exposing partial results', async () => {
    let failed = false;
    const user = renderSellerPickers((query, selected) => {
      if (selected && query === 'A' && !failed) {
        failed = true;
        return throwError(() => new Error('Offline'));
      }
      return of(selected ? results('Amir') : results('Ali'));
    });
    await user.click(screen.getByText('Change seller'));
    await screen.findByText('Amir');
    await user.keyboard('A');
    await screen.findByRole('alert');
    expect(screen.queryByText('Ali')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Amir')).toBeVisible();
    expect(screen.getByText('Ali')).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(persistField).not.toHaveBeenCalled();
  });
});
