import { type RefObject, useEffect, useState } from 'react';
import {
  useBlocker,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';

const dirtyField = '[data-testid="repair-draft"] input';

const RepairGuardEffect = ({ container }: { container: HTMLElement }) => {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname ||
      currentLocation.search !== nextLocation.search ||
      currentLocation.hash !== nextLocation.hash,
  );

  useEffect(() => {
    if (blocker.state === 'blocked') {
      blocker.reset();
      const input = container.querySelector<HTMLInputElement>(dirtyField);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: 'nearest' });
    }
  }, [blocker, container]);

  useEffect(() => {
    const confirmLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };

    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, []);

  return null;
};

type Layer = 'closed' | 'price' | 'audit' | 'both';

const readLayer = (summary: HTMLElement): Layer => {
  const price = summary.querySelector('[data-testid="price-history"]');
  const audit = summary.querySelector('[data-testid="area-audit"]');

  if (audit) return price ? 'both' : 'audit';

  return price ? 'price' : 'closed';
};

const depth = { closed: 0, price: 1, audit: 1, both: 2 };
const hasPrice = (layer: Layer) => layer === 'price' || layer === 'both';

const capturePreviewScroll = (row: HTMLElement) => {
  const offsets = [];
  for (let node = row.parentElement; node; node = node.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) {
      const top = node.scrollTop;
      offsets.push({ node, top, opened: top });
    }
  }
  return offsets;
};

// Loading can reflow the row. Keep the click position unless the operator
// interacted with the scroll region before the player was ready.
const watchPreviewScroll = (
  offsets: ReturnType<typeof capturePreviewScroll>,
) => {
  const region = offsets.at(-1)?.node;
  const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
  };
  for (const type of events) {
    region?.addEventListener(type, interrupt, { capture: true, passive: true });
  }
  return () => {
    for (const type of events)
      region?.removeEventListener(type, interrupt, true);
    if (interrupted) {
      for (const offset of offsets) offset.top = offset.node.scrollTop;
    }
  };
};

const createCallTracker = () => {
  let current:
    | { summary: HTMLElement; request: Element | null; id: string }
    | undefined;

  return (summary: HTMLElement | null, request: Element | null = null) => {
    if (!summary) {
      current = undefined;
      return;
    }
    if (current?.summary === summary && current.request === request) {
      return { id: current.id, changed: false };
    }

    current = { summary, request, id: uuidv4() };
    return { id: current.id, changed: true };
  };
};

export const ListingNavigation = ({
  container,
  widgetId,
}: {
  container: RefObject<HTMLDivElement | null>;
  widgetId: string;
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const action = useNavigationType();
  const [dirty, setDirty] = useState(false);
  const [trackCall] = useState(createCallTracker);
  const [previewScroll] = useState(
    () => new WeakMap<HTMLElement, ReturnType<typeof capturePreviewScroll>>(),
  );

  const [previewOrigin, setPreviewOrigin] = useState<{
    fromKey: string;
    listing: string;
  }>();

  useEffect(() => {
    const root = container.current;
    if (!root) return;

    const { pathname, search, hash, state, key } = location;
    const preview = state?.repairPreview;
    const tracked = preview?.widgetId === widgetId;
    let returning = action === 'POP' && previewOrigin?.fromKey === key;
    const repairSelector = '[data-testid^="listing-repair-"]';
    const listing = returning
      ? previewOrigin?.listing
      : tracked
        ? preview.listing
        : undefined;
    let row = listing
      ? Array.from(root.querySelectorAll<HTMLElement>(repairSelector)).find(
          (item) => item.dataset.testid === listing,
        )
      : undefined;
    const close = () =>
      row?.querySelector<HTMLButtonElement>(
        '[data-testid="repair-preview-close"]',
      );
    let wasOpen = !!close();
    let restoreScroll: ReturnType<typeof capturePreviewScroll> = [];
    if (!returning) setPreviewOrigin(tracked ? preview : undefined);

    const focus = (element?: HTMLElement | null) => {
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    let stopWatching: (() => void) | undefined;
    const jump = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (
        event.target.closest(
          'button[data-testid="repair-preview-open"],button[data-testid="repair-preview-close"]',
        )
      ) {
        row = event.target.closest<HTMLElement>(repairSelector) ?? undefined;
        wasOpen = !!close();
        if (!row) return;
        if (!wasOpen) {
          stopWatching?.();
          const offsets = capturePreviewScroll(row);
          previewScroll.set(row, offsets);
          stopWatching = watchPreviewScroll(offsets);
          restoreScroll = [];
          return;
        }
        // Keep any movement since revealing the player, before the browser
        // clamps the list and re-anchors the surrounding page on collapse.
        const offsets = previewScroll.get(row) ?? [];
        restoreScroll = offsets.some(
          ({ node, opened }) => node.scrollTop !== opened,
        )
          ? capturePreviewScroll(row)
          : offsets;
        return;
      }
      const button = event.target.closest<HTMLButtonElement>(
        'button[data-testid^="repair-jump-"]',
      );
      const field = button?.dataset.testid?.slice('repair-jump-'.length);
      if (field !== 'floor' && field !== 'rooms') return;
      const repair = button?.closest('[data-testid^="listing-repair-"]');
      focus(
        repair?.querySelector<HTMLInputElement>(
          '[data-testid="repair-' + field + '"]',
        ),
      );
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        !(event.target instanceof Element) ||
        !event.target.closest('[data-testid="repair-preview"]')
      )
        return;
      if (state?.recordPanels) {
        // The panel can leave DOM focus on its opener. Route Escape through
        // Back once, before the worker and document shortcuts both run.
        const repair = state.recordPanels.layers?.at(-1)?.opener?.repair;
        const offer = event.target.closest<HTMLElement>(repairSelector);
        if (!repair || repair.listing !== offer?.dataset.testid) return;
        event.stopPropagation();
        if (!event.repeat) navigate(-1);
        return;
      }
      event.stopPropagation();
      if (event.repeat) return;
      event.target
        .closest('[data-testid="repair-preview"]')
        ?.querySelector<HTMLButtonElement>(
          '[data-testid="repair-preview-close"]',
        )
        ?.click();
    };

    let moving = false;
    const sync = () => {
      if (moving || state?.recordPanels || !row) return;
      const current = tracked && row.dataset.testid === preview.listing;
      const toggle = close();
      if (!toggle) {
        const opener = row.querySelector<HTMLButtonElement>(
          '[data-testid="repair-preview-open"]',
        );
        if (opener?.disabled) return;
        stopWatching?.();
        stopWatching = undefined;
        if (wasOpen) {
          for (const { node, top } of restoreScroll) {
            if (opener && node.contains(opener)) node.scrollTop = top;
          }
          restoreScroll = [];
          previewScroll.delete(row);
          focus(opener);
          if (!current) setPreviewOrigin(tracked ? preview : undefined);
          if (current) {
            moving = true;
            navigate(-1);
          }
        }
        wasOpen = false;
        return;
      }
      if (toggle.disabled) return;
      if (returning) {
        returning = false;
        toggle.click();
        return;
      }
      if (wasOpen) return;
      wasOpen = true;
      stopWatching?.();
      stopWatching = undefined;
      focus(
        row.querySelector<HTMLElement>(
          '[data-testid="repair-preview-player"]',
        ) ??
          row.querySelector<HTMLElement>(
            '[data-testid="repair-preview-upload"]:enabled',
          ) ??
          toggle,
      );
      for (const offset of previewScroll.get(row) ?? []) {
        offset.opened = offset.node.scrollTop;
      }
      if (!current) {
        moving = true;
        navigate(
          { pathname, search, hash },
          {
            preventScrollReset: true,
            state: {
              ...state,
              repairPreview: {
                widgetId,
                fromKey: key,
                listing: row.dataset.testid,
              },
            },
          },
        );
      }
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-testid', 'disabled'],
    });
    root.addEventListener('click', jump, true);
    if (returning && wasOpen) sync();
    else if (returning) setPreviewOrigin(tracked ? preview : undefined);
    root.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      stopWatching?.();
      root.removeEventListener('click', jump, true);
      root.removeEventListener('keydown', escape, true);
    };
  }, [
    action,
    container,
    location,
    navigate,
    previewOrigin,
    previewScroll,
    widgetId,
  ]);

  useEffect(() => {
    const root = container.current;
    if (!root) return;

    const { pathname, search, hash, state } = location;
    const isListing = pathname.startsWith('/object/listing/');
    if (
      !isListing &&
      !pathname.startsWith('/page/') &&
      !pathname.startsWith('/object/person/')
    ) {
      setDirty(false);
      return;
    }

    const entry = state?.listingExplanation;
    const selector = isListing
      ? '[data-testid="price-sources"]'
      : '[data-testid="call-panel"] [data-testid="price-sources"]';
    const initial = root.querySelector<HTMLElement>(selector);
    let from = action === 'POP' && initial ? readLayer(initial) : 'closed';
    let restoring = action === 'POP';
    let waiting: Layer | undefined;
    let navigating = false;

    const sync = () => {
      setDirty(!!root.querySelector(dirtyField));
      if (navigating) return;
      const summary = root.querySelector<HTMLElement>(selector);
      if (!summary) {
        trackCall(null);
        return;
      }

      const shown = readLayer(summary);
      // Only the still-mounted call may replay its entries. Never put a
      // request, account identifier or draft in history.
      const call = isListing
        ? undefined
        : trackCall(
            summary,
            root.querySelector(
              '[data-testid^="call-request-"][aria-pressed="true"]',
            ),
          );
      if (call?.changed) {
        // Two requests can share an offer and therefore the same DOM node.
        from = shown;
        restoring = shown !== 'closed';
        waiting = undefined;
      }
      const callId = call?.id;
      const target: Layer =
        entry?.widgetId === widgetId &&
        entry.path === pathname &&
        entry.callId === callId
          ? entry.layer
          : 'closed';
      const price = summary.querySelector<HTMLButtonElement>(
        '[data-testid="price-toggle"]',
      );
      const area = summary.querySelector<HTMLButtonElement>(
        '[data-testid="area-toggle"]',
      );

      if (restoring && from === target) restoring = false;
      if (restoring) {
        // The worker updates the host asynchronously. Wait for each toggle
        // before replaying the next one, without pushing another entry.
        if (shown !== target) {
          if (waiting === shown) return;
          const toggle = hasPrice(shown) !== hasPrice(target) ? price : area;

          if (toggle) {
            waiting = shown;
            toggle.click();
          }
          return;
        }
        restoring = false;
        const focus =
          target === 'both' ||
          target === 'audit' ||
          (from === 'both' && target === 'price') ||
          (from === 'audit' && target === 'closed')
            ? area
            : price;
        focus?.focus({ preventScroll: true });
        focus?.scrollIntoView({ block: 'nearest' });
        return;
      }

      if (shown === target) return;
      navigating = true;
      if (depth[shown] < depth[target]) {
        navigate(depth[shown] - depth[target]);
      } else {
        navigate(
          { pathname, search, hash },
          {
            preventScrollReset: true,
            replace: depth[shown] === depth[target],
            state: {
              ...state,
              listingExplanation: {
                widgetId,
                path: pathname,
                layer: shown,
                callId,
              },
            },
          },
        );
      }
    };

    // A refreshed record may no longer offer the audit. A real interaction
    // takes precedence over any restore waiting for that control.
    const interrupt = () => {
      restoring = false;
    };
    root.addEventListener('pointerdown', interrupt, true);
    root.addEventListener('keydown', interrupt, true);
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-testid', 'aria-pressed'],
    });
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) sync();
    });
    return () => {
      disposed = true;
      observer.disconnect();
      root.removeEventListener('pointerdown', interrupt, true);
      root.removeEventListener('keydown', interrupt, true);
    };
  }, [action, container, location, navigate, trackCall, widgetId]);

  return dirty && container.current ? (
    <RepairGuardEffect container={container.current} />
  ) : null;
};
