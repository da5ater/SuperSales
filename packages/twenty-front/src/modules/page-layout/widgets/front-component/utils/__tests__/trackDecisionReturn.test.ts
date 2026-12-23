import { trackDecisionReturn } from '@/page-layout/widgets/front-component/utils/trackDecisionReturn';

const queue = () => {
  const container = document.createElement('div');
  container.style.overflowY = 'auto';
  document.body.append(container);
  const edit = document.createElement('button');
  edit.dataset.testid = 'decision-edit-flat';
  edit.scrollIntoView = jest.fn();

  return { container, edit };
};

const mount = (container: HTMLElement) =>
  trackDecisionReturn(container, 'decisions', 'today', true);

describe('trackDecisionReturn', () => {
  const css = window.CSS;

  beforeEach(() => {
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { escape: (id: string) => id },
    });

    const { container, edit } = queue();
    container.append(edit);
    container.scrollTop = 520;
    const cleanup = mount(container);
    edit.click();
    cleanup();
    container.remove();
  });

  afterEach(() => {
    Object.defineProperty(window, 'CSS', { configurable: true, value: css });
    document.body.replaceChildren();
  });

  it.each(['restored', 'cancelled'])(
    'does not replay an edit that was %s when returning from another card',
    async (outcome) => {
      const first = queue();
      const strictModeCleanup = mount(first.container);
      strictModeCleanup();
      const cleanup = mount(first.container);
      if (outcome === 'cancelled') {
        window.dispatchEvent(new Event('wheel'));
      }
      first.container.append(first.edit);
      await Promise.resolve();
      expect(first.container.scrollTop).toBe(outcome === 'restored' ? 520 : 0);
      expect(document.activeElement === first.edit).toBe(
        outcome === 'restored',
      );
      cleanup();
      first.container.remove();

      const second = queue();
      second.container.append(second.edit);
      const dispose = mount(second.container);
      expect(second.container.scrollTop).toBe(0);
      expect(document.activeElement).not.toBe(second.edit);
      dispose();
    },
  );
});
