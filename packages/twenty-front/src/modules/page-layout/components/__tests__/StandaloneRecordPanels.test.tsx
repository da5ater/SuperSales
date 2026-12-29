import { MockedProvider } from '@apollo/client/testing/react';
import { useCommandMenuHotKeys } from '@/command-menu/hooks/useCommandMenuHotKeys';
import { metadataStoreState } from '@/metadata-store/states/metadataStoreState';
import { StandaloneRecordPanels } from '@/page-layout/components/StandaloneRecordPanels';
import { RecordPanelNavigationContext } from '@/page-layout/contexts/RecordPanelNavigationContext';
import { recordPanelOpenButtonId } from '@/page-layout/utils/recordPanelOpener';
import { isSidePanelOpenedState } from '@/side-panel/states/isSidePanelOpenedState';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { useContext } from 'react';
import { MemoryRouter } from 'react-router-dom';

const Videos = () => {
  const open = useContext(RecordPanelNavigationContext);
  useCommandMenuHotKeys();

  return (
    <div data-widget-id="videos" id="record-table-medias-listing">
      <div data-selectable-id="clip">
        <a
          href="/object/media/clip"
          onMouseDown={(event) => {
            event.preventDefault();
            open?.(event.currentTarget, jest.fn());
          }}
        >
          edited.mp4
        </a>
      </div>
    </div>
  );
};

const setup = (field: string, draft: string) => {
  const store = createStore();
  store.set(metadataStoreState.atomFamily('objectMetadataItems'), {
    current: [{ id: 'media', nameSingular: 'media', labelSingular: 'Media' }],
    draft: [],
    status: 'up-to-date',
  });

  const view = (loaded: boolean) => (
    <MockedProvider>
      <Provider store={store}>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          initialEntries={['/object/listing/one#vivia']}
        >
          <StandaloneRecordPanels>
            <input
              aria-label={field}
              onKeyDown={(event) => {
                if (event.key === 'Escape') event.currentTarget.value = '';
              }}
            />
            <Videos />
          </StandaloneRecordPanels>
          <div data-side-panel="">
            {loaded && (
              <button id={recordPanelOpenButtonId('clip')}>Open</button>
            )}
          </div>
        </MemoryRouter>
      </Provider>
    </MockedProvider>
  );

  const { rerender } = render(view(false));
  const input = screen.getByRole('textbox', { name: field });
  const filename = screen.getByRole('link');
  input.focus();
  fireEvent.change(input, { target: { value: draft } });
  fireEvent.mouseDown(filename);
  expect(store.get(isSidePanelOpenedState.atom)).toBe(true);
  return { store, input, filename, load: () => rerender(view(true)) };
};

it.each([
  { field: 'floor', draft: '7', loaded: false },
  { field: 'rooms', draft: '٧', loaded: true },
])(
  'Escape dismisses a video without cancelling $field (loaded: $loaded)',
  async ({ field, draft, loaded }) => {
    const { store, input, filename, load } = setup(field, draft);
    if (loaded) {
      load();
      await waitFor(() => expect(screen.getByRole('button')).toHaveFocus());
    }
    fireEvent.keyDown(document.activeElement ?? document, {
      key: 'Escape',
      code: 'Escape',
    });
    expect(input).toHaveValue(draft);
    expect(store.get(isSidePanelOpenedState.atom)).toBe(false);
    expect(filename).toHaveFocus();
  },
);

it('leaves a later focus choice alone when the video loads', async () => {
  const { input, filename, load } = setup('rooms', '7');
  expect(filename).toHaveFocus();
  input.focus();
  await act(async () => load());
  expect(input).toHaveFocus();
});
