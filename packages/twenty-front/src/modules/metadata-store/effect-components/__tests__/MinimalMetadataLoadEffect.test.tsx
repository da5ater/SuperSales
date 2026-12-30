import {
  currentUserState,
  type CurrentUser,
} from '@/auth/states/currentUserState';
import {
  currentWorkspaceMemberState,
  type CurrentWorkspaceMember,
} from '@/auth/states/currentWorkspaceMemberState';
import {
  currentWorkspaceState,
  type CurrentWorkspace,
} from '@/auth/states/currentWorkspaceState';
import { isCurrentUserLoadedState } from '@/auth/states/isCurrentUserLoadedState';
import { tokenPairState } from '@/auth/states/tokenPairState';
import { MinimalMetadataLoadEffect } from '@/metadata-store/effect-components/MinimalMetadataLoadEffect';
import { isMinimalMetadataReadyState } from '@/metadata-store/states/isMinimalMetadataReadyState';
import { metadataStoreState } from '@/metadata-store/states/metadataStoreState';
import { FIND_MANY_OBJECT_METADATA_ITEMS } from '@/object-metadata/graphql/queries';
import { dynamicActivate } from '~/utils/i18n/dynamicActivate';
import { i18n } from '@lingui/core';
import { act, render, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { type DocumentNode } from 'graphql';
import { ErrorBoundary } from 'react-error-boundary';
import {
  type AuthTokenPair,
  WorkspaceActivationStatus,
} from '~/generated-metadata/graphql';

jest.mock('~/utils/i18n/dynamicActivate', () => ({
  dynamicActivate: jest.fn(),
}));

const mockClient = { query: jest.fn() };
jest.mock('@apollo/client/react', () => ({
  ...jest.requireActual('@apollo/client/react'),
  useApolloClient: () => mockClient,
}));

const navigation = metadataStoreState.atomFamily('navigationMenuItems');
const fields = metadataStoreState.atomFamily('fieldMetadataItems');
const ready = isMinimalMetadataReadyState.atom;
const fieldId = '6d6db8ea-9f19-4a63-92b7-c70d6926d669';

const start = (id: string, locale: string, workspaceId = 'office') => {
  const store = createStore();
  store.set(tokenPairState.atom, {
    accessOrWorkspaceAgnosticToken: { token: 'test' },
  } as AuthTokenPair);
  store.set(currentUserState.atom, { id: 'user' } as CurrentUser);
  store.set(currentWorkspaceState.atom, {
    id: workspaceId,
    activationStatus: WorkspaceActivationStatus.ACTIVE,
  } as CurrentWorkspace);
  store.set(currentWorkspaceMemberState.atom, {
    id,
    locale,
  } as CurrentWorkspaceMember);
  store.set(isCurrentUserLoadedState.atom, true);
  const { unmount } = render(
    <Provider store={store}>
      <ErrorBoundary fallback={<div>Failed</div>}>
        <MinimalMetadataLoadEffect />
      </ErrorBoundary>
    </Provider>,
  );
  return { store, unmount };
};

const respond = (name: string, delay?: Promise<void>) => {
  mockClient.query.mockImplementation(
    async ({ query }: { query: DocumentNode }) => {
      if (query === FIND_MANY_OBJECT_METADATA_ITEMS) await delay;
      return {
        data: {
          minimalMetadata: {
            objectMetadataItems: [{ id: 'property' }],
            views: [],
            collectionHashes: [
              { collectionName: 'navigationMenuItem', hash: 'unchanged' },
            ],
          },
          objects: {
            edges: [
              {
                node: {
                  id: 'property',
                  labelIdentifierFieldMetadataId: fieldId,
                  fieldsList: [{ id: fieldId, name: 'name' }],
                  indexMetadataList: [],
                },
              },
            ],
          },
          navigationMenuItems: [{ name }],
          getViews: [],
          getPageLayouts: [],
          commandMenuItems: [],
          frontComponents: [],
          findManyLogicFunctions: [],
        },
      };
    },
  );
};

afterEach(() => {
  sessionStorage.clear();
  createStore().set(tokenPairState.atom, null);
  mockClient.query.mockReset();
});

it.each([
  ['english', 'en', 'office'],
  ['family', 'en', 'office'],
  ['other', 'ar-SA', 'office'],
  ['family', 'ar-SA', 'second'],
])(
  'isolates matching hashes for %s, %s, %s',
  async (id, locale, workspaceId) => {
    respond('اليوم');
    const first = start('family', 'ar-SA');
    await waitFor(() => expect(first.store.get(ready)).toBe(true));
    expect(first.store.get(navigation).current).toEqual([{ name: 'اليوم' }]);
    first.unmount();
    respond('Other page');
    const second = start(id, locale, workspaceId);
    await waitFor(() => expect(second.store.get(ready)).toBe(true));
    expect(second.store.get(navigation).current).toEqual([
      { name: 'Other page' },
    ]);
  },
);

it('keeps the departing record gated until sign-out navigation', async () => {
  respond('Today');
  const { store } = start('member', 'en');
  await waitFor(() => expect(store.get(ready)).toBe(true));
  expect(store.get(fields).current).toHaveLength(1);

  act(() => {
    store.set(tokenPairState.atom, null);
  });
  expect(store.get(fields).current).toEqual([]);
  expect(store.get(ready)).toBe(false);

  // A new anonymous session must still reach the sign-in redirect.
  act(() => {
    store.set(currentUserState.atom, null);
  });
  expect(store.get(ready)).toBe(true);
});

it('allows onboarding without workspace metadata', async () => {
  respond('Today');
  const { store } = start('member', 'en');
  await waitFor(() => expect(store.get(ready)).toBe(true));
  act(() => {
    store.set(currentWorkspaceState.atom, {
      id: 'next-office',
      activationStatus: WorkspaceActivationStatus.ONGOING_CREATION,
    } as CurrentWorkspace);
  });
  expect(store.get(fields).current).toEqual([]);
  expect(store.get(ready)).toBe(true);
});

it('keeps the matching tab snapshot on reload', async () => {
  respond('Today');
  const first = start('member', 'en');
  await waitFor(() => expect(first.store.get(ready)).toBe(true));
  first.unmount();
  respond('Unexpected request');
  const second = start('member', 'en');
  await waitFor(() => expect(second.store.get(ready)).toBe(true));
  expect(second.store.get(navigation).current).toEqual([{ name: 'Today' }]);
});

it('holds the title until its field exists and discards a late previous answer', async () => {
  let finish!: () => void;
  const delay = new Promise<void>((resolve) => {
    finish = resolve;
  });
  respond('اليوم', delay);
  const { store } = start('family', 'ar-SA');
  await waitFor(() =>
    expect(mockClient.query).toHaveBeenCalledWith(
      expect.objectContaining({
        query: FIND_MANY_OBJECT_METADATA_ITEMS,
        context: { queryDeduplication: false },
      }),
    ),
  );
  expect(store.get(ready)).toBe(false);
  expect(store.get(fields).current).toEqual([]);
  expect(store.get(navigation).current).toEqual([]);
  respond('Today');
  act(() => {
    store.set(currentWorkspaceMemberState.atom, {
      id: 'english',
      locale: 'en',
    } as CurrentWorkspaceMember);
  });
  await waitFor(() => expect(store.get(ready)).toBe(true));
  expect(store.get(fields).current).toEqual([
    { id: fieldId, name: 'name', objectMetadataId: 'property' },
  ]);
  await act(async () => {
    finish();
    await delay;
  });
  expect(store.get(navigation).current).toEqual([{ name: 'Today' }]);
});

it('supersedes a pending catalog even when returning to the visible language', async () => {
  i18n.load('en', {});
  i18n.activate('en');
  respond('Today');
  const { store } = start('member', 'en');
  await waitFor(() => expect(store.get(ready)).toBe(true));
  const activate = jest.mocked(dynamicActivate);
  activate.mockClear();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  activate.mockReturnValueOnce(pending);
  const select = (locale: string) =>
    act(() => {
      store.set(currentWorkspaceMemberState.atom, {
        id: 'member',
        locale,
      } as CurrentWorkspaceMember);
    });
  select('ar-SA');
  select('en');
  expect(activate.mock.calls).toEqual([['ar-SA'], ['en']]);
  await act(async () => {
    finish();
    await pending;
  });
  await waitFor(() => expect(store.get(ready)).toBe(true));
  expect(store.get(navigation).current).toEqual([{ name: 'Today' }]);
});
