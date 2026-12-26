import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMouseDownNavigation } from '@ui/utilities/navigation/hooks/useMouseDownNavigation';
import { type TriggerEventType } from '@ui/utilities/navigation/types/trigger-event.type';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

const Settings = ({
  onBeforeNavigation,
  triggerEvent,
}: {
  onBeforeNavigation: () => void;
  triggerEvent?: TriggerEventType;
}) => {
  const to = '/settings/profile';
  const handlers = useMouseDownNavigation({
    to,
    onBeforeNavigation,
    triggerEvent,
  });
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <>
      <Link
        to={to}
        onClick={handlers.onClick}
        onMouseDown={handlers.onMouseDown}
      >
        Profile
      </Link>
      <button onClick={() => navigate(-1)}>Back</button>
      <output>{pathname}</output>
    </>
  );
};

const renderSettings = (triggerEvent?: TriggerEventType) => {
  const onBeforeNavigation = jest.fn();

  render(
    <MemoryRouter initialEntries={['/settings/experience']}>
      <Settings
        onBeforeNavigation={onBeforeNavigation}
        triggerEvent={triggerEvent}
      />
    </MemoryRouter>,
  );

  return {
    link: screen.getByRole('link'),
    status: screen.getByRole('status'),
    onBeforeNavigation,
  };
};

describe('useMouseDownNavigation', () => {
  it('navigates once when Enter activates a focused link', async () => {
    const user = userEvent.setup();
    const { link, status, onBeforeNavigation } = renderSettings();

    link.focus();
    await user.keyboard('{Enter}');
    expect(status).toHaveTextContent('/settings/profile');
    expect(onBeforeNavigation).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Back'));
    expect(status).toHaveTextContent('/settings/experience');
  });

  it.each(['MOUSE_DOWN', 'CLICK'] as const)(
    'navigates once on %s for a pointer',
    (triggerEvent) => {
      const { link, status, onBeforeNavigation } = renderSettings(triggerEvent);

      fireEvent.mouseDown(link, { detail: 1 });
      expect(status).toHaveTextContent(
        triggerEvent === 'CLICK' ? '/settings/experience' : '/settings/profile',
      );
      expect(fireEvent.click(link, { detail: 1 })).toBe(false);
      expect(onBeforeNavigation).toHaveBeenCalledTimes(1);
      expect(status).toHaveTextContent('/settings/profile');
      fireEvent.click(screen.getByText('Back'));
      expect(status).toHaveTextContent('/settings/experience');
    },
  );

  it('leaves modified clicks to the browser and respects canceled activation', () => {
    const { link, status } = renderSettings();

    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(status).toHaveTextContent('/settings/experience');
  });
});
