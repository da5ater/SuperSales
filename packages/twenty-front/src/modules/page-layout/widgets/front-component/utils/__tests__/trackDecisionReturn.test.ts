import { trackDecisionReturn } from '@/page-layout/widgets/front-component/utils/trackDecisionReturn';

const button = (id: string) => {
  const control = document.createElement('button');
  control.dataset.testid = id;
  control.scrollIntoView = jest.fn();

  return control;
};

const queue = (filtered = false) => {
  const container = document.createElement('div');
  container.style.overflowY = 'auto';
  document.body.append(container);

  const priority = button('today-ranked');
  const due = button(filtered ? 'today-clear-due' : 'today-due-only');
  const rows = document.createElement('div');
  rows.dataset.testid = filtered ? 'today-list' : 'today-board';
  const first = button('decision-edit-vivia.listing.question.first');
  const second = button('decision-edit-vivia.listing.question.second');
  first.textContent = 'Edit';
  second.textContent = 'Edit';
  rows.append(first, second);
  container.append(priority, due, rows);

  return { container, priority, due, rows, second };
};

const mount = (container: HTMLElement, traversal = true, member = 'member') =>
  trackDecisionReturn(container, 'decisions', 'today', traversal, member);

describe('trackDecisionReturn', () => {
  const css = window.CSS;

  beforeEach(() => {
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { escape: (id: string) => id },
    });

    const { container, second } = queue(true);
    container.scrollTop = 520;
    const cleanup = mount(container, false);
    second.click();
    cleanup();
    container.remove();
  });

  afterEach(() => {
    Object.defineProperty(window, 'CSS', { configurable: true, value: css });
    document.body.replaceChildren();
  });

  it('waits for both filters before focusing the second question about the same flat', async () => {
    const { container, priority, due, rows, second } = queue();
    const rank = jest.fn();
    const filter = jest.fn();
    priority.onclick = rank;
    due.onclick = filter;
    const cleanup = mount(container);
    container.append(document.createElement('span'));
    await Promise.resolve();
    expect(rank).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(second);
    expect(container.scrollTop).toBe(0);

    rows.dataset.testid = 'today-list';
    await Promise.resolve();
    expect(filter).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(second);

    due.dataset.testid = 'today-clear-due';
    await Promise.resolve();
    expect(document.activeElement).toBe(second);
    expect(container.scrollTop).toBe(520);
    cleanup();
  });

  it('restores this week before focusing the same campaign for a property', async () => {
    const { container, rows } = queue();
    const week = button('marketing-week');
    const first = button('marketing-property-first');
    const second = button('marketing-property-second');
    rows.replaceChildren(first, second);
    container.prepend(week);
    rows.dataset.testid = 'marketing-week-cards';
    container.scrollTop = 310;
    const leave = mount(container, false);
    second.click();
    leave();

    rows.dataset.testid = 'marketing-cards';
    container.scrollTop = 0;
    const filter = jest.fn();
    week.onclick = filter;
    const cleanup = mount(container);
    await Promise.resolve();
    expect(filter).toHaveBeenCalledTimes(1);
    expect(container.scrollTop).toBe(0);

    rows.dataset.testid = 'marketing-week-cards';
    await Promise.resolve();
    expect(document.activeElement).toBe(second);
    expect(container.scrollTop).toBe(310);
    cleanup();
  });

  it('restores scroll without focusing another decision when the opener is gone', async () => {
    const { container, rows, second } = queue(true);
    second.remove();
    const cleanup = mount(container);
    await Promise.resolve();
    expect(container.scrollTop).toBe(520);
    expect(rows.contains(document.activeElement)).toBe(false);
    cleanup();
  });

  it('stops restoring after user input while waiting for Priority', async () => {
    const { container, due, rows, second } = queue();
    const filter = jest.fn();
    due.onclick = filter;
    const cleanup = mount(container);
    await Promise.resolve();
    window.dispatchEvent(new Event('keydown'));
    rows.dataset.testid = 'today-list';
    await Promise.resolve();
    expect(filter).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(second);
    expect(container.scrollTop).toBe(0);
    cleanup();
  });

  it.each([
    { entry: 'fresh entry', traversal: false, member: 'member' },
    { entry: 'different workspace member', traversal: true, member: 'other' },
  ])('leaves a $entry alone', async ({ traversal, member }) => {
    const { container, priority, due, second } = queue();
    const change = jest.fn();
    priority.onclick = change;
    due.onclick = change;
    const cleanup = mount(container, traversal, member);
    await Promise.resolve();
    expect(change).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(second);
    expect(container.scrollTop).toBe(0);
    cleanup();
  });

  it.each(['restored', 'cancelled'])(
    'does not replay an edit that was %s when returning from another card',
    async (outcome) => {
      const returned = queue(true);
      returned.rows.remove();
      const strictModeCleanup = mount(returned.container);
      strictModeCleanup();
      const cleanup = mount(returned.container);
      if (outcome === 'cancelled') {
        window.dispatchEvent(new Event('wheel'));
      }
      returned.container.append(returned.rows);
      await Promise.resolve();
      expect(returned.container.scrollTop).toBe(
        outcome === 'restored' ? 520 : 0,
      );
      expect(document.activeElement === returned.second).toBe(
        outcome === 'restored',
      );
      cleanup();
      returned.container.remove();

      const later = queue(true);
      const dispose = mount(later.container);
      await Promise.resolve();
      expect(later.container.scrollTop).toBe(0);
      expect(document.activeElement).not.toBe(later.second);
      dispose();
    },
  );
});
