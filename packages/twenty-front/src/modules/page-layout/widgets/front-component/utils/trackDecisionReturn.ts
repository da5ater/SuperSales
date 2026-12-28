type DecisionReturn = {
  widgetId: string;
  locationKey: string;
  memberId: string;
  ranked: boolean;
  dueOnly: boolean;
  weekOnly: boolean;
  controlId: string;
  offsets: number[];
};

let lastEdit: DecisionReturn | undefined;

const scrollParents = (element: HTMLElement) => {
  const parents: HTMLElement[] = [];

  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) {
      parents.push(node);
    }
  }

  return parents;
};

export const trackDecisionReturn = (
  container: HTMLElement,
  widgetId: string,
  locationKey: string,
  isTraversal: boolean,
  memberId: string,
) => {
  const controller = new AbortController();
  const { signal } = controller;

  let captured: DecisionReturn | undefined;
  const discard = () => {
    if (lastEdit === captured) lastEdit = undefined;
  };

  container.addEventListener(
    'click',
    (event) => {
      const button =
        event.target instanceof Element
          ? event.target.closest<HTMLButtonElement>(
              'button[data-testid^="decision-edit-"], button[data-testid^="marketing-property-"]',
            )
          : null;
      const controlId = button?.dataset.testid;

      if (button && !button.disabled && controlId) {
        captured = {
          widgetId,
          locationKey,
          memberId,
          ranked: !!button.closest('[data-testid="today-list"]'),
          dueOnly: !!container.querySelector('[data-testid="today-clear-due"]'),
          weekOnly: !!button.closest('[data-testid="marketing-week-cards"]'),
          controlId,
          offsets: scrollParents(button).map((node) => node.scrollTop),
        };
        lastEdit = captured;
        window.addEventListener('pointerdown', discard, {
          capture: true,
          signal,
        });
        window.addEventListener('keydown', discard, { capture: true, signal });
      }
    },
    { capture: true, signal },
  );

  const edit = lastEdit;

  if (
    edit?.widgetId === widgetId &&
    (!isTraversal ||
      edit.locationKey !== locationKey ||
      edit.memberId !== memberId)
  ) {
    lastEdit = undefined;
  } else if (edit?.widgetId === widgetId) {
    const { controlId, offsets, ranked, dueOnly, weekOnly } = edit;
    let waitingFor: string | undefined;
    const observer = new MutationObserver(restore);
    const timeout = window.setTimeout(stop, 30000);

    function stop() {
      // Strict Mode can tear down the effect before the queue has loaded.
      if (!signal.aborted && lastEdit === edit) {
        lastEdit = undefined;
      }
      observer.disconnect();
      window.clearTimeout(timeout);
      window.removeEventListener('pointerdown', stop, true);
      window.removeEventListener('keydown', stop, true);
      window.removeEventListener('wheel', stop, true);
    }

    function select(id: string) {
      if (waitingFor === id) return;
      const toggle = container.querySelector<HTMLButtonElement>(
        `button[data-testid="${id}"]`,
      );
      if (!toggle || toggle.disabled) return;

      waitingFor = id;
      toggle.click();
    }

    function restore() {
      const rows = container.querySelector<HTMLElement>(
        '[data-testid="today-board"], [data-testid="today-list"], ' +
          '[data-testid="marketing-cards"], [data-testid="marketing-week-cards"]',
      );
      if (!rows) return;

      if (weekOnly && rows.matches('[data-testid="marketing-cards"]')) {
        select('marketing-week');
        return;
      }
      if (ranked && rows.matches('[data-testid="today-board"]')) {
        select('today-ranked');
        return;
      }
      if (
        dueOnly &&
        !container.querySelector('[data-testid="today-clear-due"]')
      ) {
        select('today-due-only');
        return;
      }

      stop();
      const button = rows.querySelector<HTMLButtonElement>(
        `button[data-testid="${CSS.escape(controlId)}"]`,
      );

      scrollParents(button ?? rows).forEach((node, index) => {
        node.scrollTop = offsets[index] ?? node.scrollTop;
      });
      if (!button) return;

      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    signal.addEventListener('abort', stop);
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('keydown', stop, true);
    window.addEventListener('wheel', stop, true);
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-testid', 'disabled'],
    });
    queueMicrotask(() => {
      if (!signal.aborted && lastEdit === edit) {
        lastEdit = undefined;
        restore();
      }
    });
  }

  return () => controller.abort();
};
