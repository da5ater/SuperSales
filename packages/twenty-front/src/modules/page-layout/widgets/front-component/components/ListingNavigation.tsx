import { type RefObject, useEffect, useRef, useState } from 'react';
import {
  useBlocker,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';

const dirtyField = '[data-testid="repair-draft"] input';

const RepairGuard = ({ container }: { container: HTMLElement }) => {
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
  const previous = useRef<Layer>('closed');

  useEffect(() => {
    const root = container.current;
    if (!root) return;

    const { pathname, search, hash, state } = location;
    const isListing = pathname.startsWith('/object/listing/');
    if (!isListing && !pathname.startsWith('/page/')) {
      setDirty(false);
      previous.current = 'closed';
      return;
    }

    const entry = state?.listingExplanation;
    const target: Layer =
      entry?.widgetId === widgetId && entry.path === pathname
        ? entry.layer
        : 'closed';
    const from = previous.current;
    previous.current = target;
    let restoring =
      action === 'POP' && (from !== target || target !== 'closed');
    let waiting: Layer | undefined;
    let navigating = false;

    const sync = () => {
      setDirty(!!root.querySelector(dirtyField));
      if (!isListing || navigating) return;
      const summary = root.querySelector<HTMLElement>(
        '[data-testid="price-sources"]',
      );

      if (!summary) return;

      const shown = readLayer(summary);
      const price = summary.querySelector<HTMLButtonElement>(
        '[data-testid="price-toggle"]',
      );
      const area = summary.querySelector<HTMLButtonElement>(
        '[data-testid="area-toggle"]',
      );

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
              listingExplanation: { widgetId, path: pathname, layer: shown },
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
      attributeFilter: ['data-testid'],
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
  }, [action, container, location, navigate, widgetId]);

  return dirty && container.current ? (
    <RepairGuard container={container.current} />
  ) : null;
};
