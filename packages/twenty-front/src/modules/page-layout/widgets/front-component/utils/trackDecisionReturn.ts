type DecisionReturn = {
  widgetId: string;
  locationKey: string;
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
) => {
  const controller = new AbortController();
  const { signal } = controller;

  container.addEventListener(
    'click',
    (event) => {
      const button =
        event.target instanceof Element
          ? event.target.closest<HTMLButtonElement>(
              'button[data-testid^="decision-edit-"]',
            )
          : null;
      const controlId = button?.dataset.testid;

      if (button && controlId) {
        lastEdit = {
          widgetId,
          locationKey,
          controlId,
          offsets: scrollParents(button).map((node) => node.scrollTop),
        };
      }
    },
    { capture: true, signal },
  );

  const edit = lastEdit;

  if (
    isTraversal &&
    edit?.widgetId === widgetId &&
    edit.locationKey === locationKey
  ) {
    const { controlId, offsets } = edit;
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

    function restore() {
      const button = container.querySelector<HTMLButtonElement>(
        `button[data-testid="${CSS.escape(controlId)}"]`,
      );

      if (!button) {
        return;
      }

      stop();
      scrollParents(button).forEach((node, index) => {
        node.scrollTop = offsets[index] ?? node.scrollTop;
      });
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    signal.addEventListener('abort', stop);
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('keydown', stop, true);
    window.addEventListener('wheel', stop, true);
    observer.observe(container, { childList: true, subtree: true });
    restore();
  }

  return () => controller.abort();
};
