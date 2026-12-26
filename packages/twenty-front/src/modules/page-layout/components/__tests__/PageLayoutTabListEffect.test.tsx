import { PageLayoutTabListEffect } from '@/page-layout/components/PageLayoutTabListEffect';
import {
  PAGE_LAYOUT_TEST_INSTANCE_ID,
  PageLayoutTestWrapper,
} from '@/page-layout/hooks/__tests__/PageLayoutTestWrapper';
import { getTabListInstanceIdFromPageLayoutId } from '@/page-layout/utils/getTabListInstanceIdFromPageLayoutId';
import { TabListFromUrlOptionalEffect } from '@/ui/layout/tab-list/components/TabListFromUrlOptionalEffect';
import { activeTabIdComponentState } from '@/ui/layout/tab-list/states/activeTabIdComponentState';
import { useAtomComponentState } from '@/ui/utilities/state/jotai/hooks/useAtomComponentState';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { PageLayoutType } from '~/generated-metadata/graphql';

const RecordTabs = ({ ids }: { ids: string[] }) => {
  const [activeTabId, setActiveTabId] = useAtomComponentState(
    activeTabIdComponentState,
  );
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();

  if (pathname === '/people') {
    return (
      <>
        <button onClick={() => setActiveTabId('notes')}>Select notes</button>
        <Link to="/people/1">Open</Link>
        <button onClick={goForward}>Forward</button>
      </>
    );
  }

  function goBack() {
    navigate(-1);
  }

  function goForward() {
    navigate(1);
  }

  return (
    <>
      <PageLayoutTabListEffect
        componentInstanceId={getTabListInstanceIdFromPageLayoutId(
          PAGE_LAYOUT_TEST_INSTANCE_ID,
        )}
        tabs={ids.map((id, position) => ({
          id,
          position,
          title: id,
          widgets: [],
          applicationId: '',
          isActive: true,
          pageLayoutId: PAGE_LAYOUT_TEST_INSTANCE_ID,
          createdAt: '',
          updatedAt: '',
        }))}
      />
      <TabListFromUrlOptionalEffect tabListIds={ids} isInSidePanel={false} />
      <Link to="#activity">Activity</Link>
      <Link to="#notes">Notes</Link>
      <button onClick={goBack}>Back</button>
      <button onClick={goForward}>Forward</button>
      <output>
        {pathname}
        {hash} {activeTabId}
      </output>
    </>
  );
};

const record = (path: string, ids = ['overview', 'activity', 'notes']) => (
  <MemoryRouter initialEntries={[path]}>
    <PageLayoutTestWrapper layoutType={PageLayoutType.RECORD_PAGE}>
      <RecordTabs ids={ids} />
    </PageLayoutTestWrapper>
  </MemoryRouter>
);

describe('record tab history', () => {
  it('restores the default tab on Back and keeps Forward and new selections in sync', () => {
    render(record('/people/1'));
    const status = screen.getByRole('status');

    expect(status).toHaveTextContent('/people/1 overview');
    fireEvent.click(screen.getByText('Activity'));
    expect(status).toHaveTextContent('/people/1#activity activity');
    fireEvent.click(screen.getByText('Back'));
    expect(status).toHaveTextContent('/people/1 overview');
    fireEvent.click(screen.getByText('Forward'));
    expect(status).toHaveTextContent('/people/1#activity activity');
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByText('Notes'));
    expect(status).toHaveTextContent('/people/1#notes notes');
    fireEvent.click(screen.getByText('Back'));
    expect(status).toHaveTextContent('/people/1 overview');
  });

  it('preserves the side panel selection when opening a record without a hash', () => {
    render(record('/people'));
    fireEvent.click(screen.getByText('Select notes'));
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByRole('status')).toHaveTextContent('/people/1 notes');
    fireEvent.click(screen.getByText('Back'));
    expect(screen.getByText('Open')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Forward'));
    expect(screen.getByRole('status')).toHaveTextContent('/people/1 notes');
  });

  it('honors an explicit initial hash when tabs arrive late', () => {
    const { rerender } = render(record('/people/1#notes', []));
    rerender(record('/people/1#notes'));
    const status = screen.getByRole('status');

    expect(status).toHaveTextContent('/people/1#notes notes');
    fireEvent.click(screen.getByText('Activity'));
    fireEvent.click(screen.getByText('Back'));
    expect(status).toHaveTextContent('/people/1#notes notes');
  });
});
