import { COMMAND_MENU_CLICK_OUTSIDE_ID } from '@/command-menu/constants/CommandMenuClickOutsideId';

const mobilePanel =
  '[data-testid="command-menu"][data-click-outside-id="' +
  COMMAND_MENU_CLICK_OUTSIDE_ID +
  '"]';
const panelSelector = '[data-side-panel], ' + mobilePanel;

type RecordPanelOpener = {
  widgetId: string;
  rowId?: string;
  href?: string;
  repair?: { button: string; listing: string };
  offsets: { id?: string; top: number; left: number }[];
};

const scrollParents = (anchor: HTMLElement) => {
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
  if (!widgetId) return;

  const listing = anchor.closest<HTMLElement>(
    '[data-testid^="listing-repair-"]',
  )?.dataset.testid;
  const target =
    anchor instanceof HTMLAnchorElement
      ? { href: anchor.href }
      : anchor instanceof HTMLButtonElement && listing && anchor.dataset.testid
        ? { button: anchor.dataset.testid, listing }
        : undefined;
  if (!target) return;

  const rowId = row(anchor);
  const panel = anchor.closest(panelSelector);
  if (nested) {
    if (!panel) return;
  } else if (
    panel ||
    ('href' in target &&
      (!rowId ||
        !anchor.closest(
          '[id^="record-table-viewings-"], [id^="record-table-medias-"]',
        )))
  ) {
    return;
  }

  return {
    widgetId,
    rowId,
    ...('href' in target ? { href: target.href } : { repair: target }),
    offsets: scrollParents(anchor).map((node) => ({
      id: node.id || undefined,
      top: node.scrollTop,
      left: node.scrollLeft,
    })),
  };
};

export const recordPanelOpenButtonId = (recordId: string) =>
  `record-panel-open-${recordId}`;

export const restoreRecordPanelOpener = (
  root: HTMLElement,
  opener: RecordPanelOpener | { openRecordId: string },
  nested: boolean,
  entryFocus?: Element | null,
) => {
  const scope =
    'openRecordId' in opener
      ? root.ownerDocument.body
      : nested
        ? (root.ownerDocument.querySelector<HTMLElement>(mobilePanel) ?? root)
        : root;
  const controller = new AbortController();
  const { signal } = controller;
  let restored: HTMLElement | undefined;
  const observer = new MutationObserver(restore);
  const resizeObserver =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(restore);
  const timeout = window.setTimeout(stop, 30000);

  function stop() {
    window.clearTimeout(timeout);
    observer.disconnect();
    resizeObserver?.disconnect();
    controller.abort();
  }

  function restore() {
    const active = root.ownerDocument.activeElement;
    if ('openRecordId' in opener) {
      if (
        active &&
        active !== root.ownerDocument.body &&
        active !== entryFocus
      ) {
        stop();
        return;
      }
      const button = root.ownerDocument.getElementById(
        recordPanelOpenButtonId(opener.openRecordId),
      );
      if (button?.closest(panelSelector)) {
        stop();
        button.focus({ preventScroll: true });
      }
      return;
    }
    const { repair } = opener;
    const anchor = restored?.isConnected
      ? restored
      : repair
        ? scope.querySelector<HTMLButtonElement>(
            '[data-widget-id="' +
              CSS.escape(opener.widgetId) +
              '"] [data-testid="' +
              CSS.escape(repair.listing) +
              '"] button[data-testid="' +
              CSS.escape(repair.button) +
              '"]',
          )
        : Array.from(scope.querySelectorAll<HTMLAnchorElement>('a[href]')).find(
            (link) =>
              link.href === opener.href &&
              widget(link) === opener.widgetId &&
              row(link) === opener.rowId &&
              Boolean(link.closest(panelSelector)) === nested,
          );
    if (
      active &&
      active !== root.ownerDocument.body &&
      active !== anchor &&
      active !== entryFocus &&
      !active.closest(panelSelector)
    ) {
      stop();
      return;
    }
    if (!anchor) {
      if (opener.rowId) {
        for (const { id, top, left } of opener.offsets) {
          if (!id?.startsWith('scroll-wrapper-record-table-scroll-')) continue;
          const table = root.ownerDocument.getElementById(id);
          if (
            table &&
            scope.contains(table) &&
            widget(table) === opener.widgetId
          ) {
            table.scrollTop = top;
            table.scrollLeft = left;
          }
        }
      }
      return;
    }
    if (restored === anchor && active !== anchor) {
      stop();
      return;
    }

    if (restored !== anchor) resizeObserver?.disconnect();
    scrollParents(anchor).forEach((node, index) => {
      if (restored !== anchor && node.firstElementChild) {
        resizeObserver?.observe(node.firstElementChild);
      }
      const offset = opener.offsets.at(index);
      if (offset !== undefined) {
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
  }

  for (const event of ['pointerdown', 'keydown', 'wheel']) {
    root.ownerDocument.addEventListener(event, stop, { capture: true, signal });
  }
  observer.observe(scope, { childList: true, subtree: true });
  restore();
  return stop;
};
