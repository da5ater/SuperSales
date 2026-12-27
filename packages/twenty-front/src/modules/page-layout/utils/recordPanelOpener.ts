type RecordPanelOpener = {
  widgetId: string;
  rowId?: string;
  href: string;
  offsets: { top: number; left: number }[];
};

const scrollParents = (anchor: HTMLAnchorElement) => {
  const parents = [];
  for (let node = anchor.parentElement; node; node = node.parentElement) {
    if (
      node.id.startsWith('scroll-wrapper-') ||
      /^(auto|scroll)$/.test(getComputedStyle(node).overflowY)
    ) {
      parents.push(node);
    }
  }
  return parents;
};

const widget = (element: HTMLElement) =>
  element.closest<HTMLElement>('[data-widget-id]')?.dataset.widgetId;

const row = (element: HTMLElement) =>
  element.closest<HTMLElement>('[data-selectable-id]')?.dataset.selectableId;

export const captureRecordPanelOpener = (
  anchor: HTMLElement,
  nested: boolean,
): RecordPanelOpener | undefined => {
  const widgetId = widget(anchor);
  if (!(anchor instanceof HTMLAnchorElement) || !widgetId) return;

  const rowId = row(anchor);
  const panel = anchor.closest('[data-side-panel]');
  if (nested) {
    if (!panel || rowId) return;
  } else if (
    panel ||
    !rowId ||
    !anchor.closest('[id^="record-table-viewings-"]')
  ) {
    return;
  }

  return {
    widgetId,
    rowId,
    href: anchor.href,
    offsets: scrollParents(anchor).map((node) => ({
      top: node.scrollTop,
      left: node.scrollLeft,
    })),
  };
};

export const restoreRecordPanelOpener = (
  root: HTMLElement,
  opener: RecordPanelOpener,
) => {
  const controller = new AbortController();
  const { signal } = controller;
  let restored: HTMLAnchorElement | undefined;
  const observer = new MutationObserver(restore);
  const timeout = window.setTimeout(stop, 30000);

  function stop() {
    window.clearTimeout(timeout);
    observer.disconnect();
    controller.abort();
  }

  function restore() {
    const anchor = restored?.isConnected
      ? restored
      : Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).find(
          (link) =>
            link.href === opener.href &&
            widget(link) === opener.widgetId &&
            row(link) === opener.rowId &&
            Boolean(link.closest('[data-side-panel]')) === !opener.rowId,
        );
    const active = root.ownerDocument.activeElement;
    if (
      active &&
      active !== root.ownerDocument.body &&
      active !== anchor &&
      !active.closest('[data-side-panel]')
    ) {
      stop();
      return;
    }
    if (!anchor) return;
    if (restored === anchor && active !== anchor) {
      stop();
      return;
    }

    scrollParents(anchor).forEach((node, index) => {
      const offset = opener.offsets.at(index);
      if (offset !== undefined && restored !== anchor) {
        node.scrollTop = offset.top;
        node.scrollLeft = offset.left;
      }

      const bounds = node.getBoundingClientRect();
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(window.innerHeight, bounds.bottom);
      if (bottom <= top) return;

      const control = anchor.getBoundingClientRect();
      if (control.top < top) {
        node.scrollTop += control.top - top;
      } else if (control.bottom > bottom) {
        node.scrollTop += control.bottom - bottom;
      }
    });
    if (restored !== anchor) {
      anchor.focus({ preventScroll: true });
      restored = anchor;
    }
    if (opener.rowId) stop();
  }

  for (const event of ['pointerdown', 'keydown', 'wheel']) {
    root.ownerDocument.addEventListener(event, stop, { capture: true, signal });
  }
  observer.observe(root, { childList: true, subtree: true });
  restore();
  return stop;
};
