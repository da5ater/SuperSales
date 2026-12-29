import {
  type RecordPanelNavigation,
  RecordPanelNavigationContext,
} from '@/page-layout/contexts/RecordPanelNavigationContext';
import {
  captureRecordPanelOpener,
  restoreRecordPanelOpener,
} from '@/page-layout/utils/recordPanelOpener';
import { useOpenRecordInSidePanel } from '@/side-panel/hooks/useOpenRecordInSidePanel';
import { useSidePanelHistory } from '@/side-panel/hooks/useSidePanelHistory';
import { viewableRecordIdComponentState } from '@/side-panel/pages/record-page/states/viewableRecordIdComponentState';
import { viewableRecordNameSingularComponentState } from '@/side-panel/pages/record-page/states/viewableRecordNameSingularComponentState';
import { sidePanelNavigationStackState } from '@/side-panel/states/sidePanelNavigationStackState';
import { PageContainer } from '@/ui/layout/page/components/PageContainer';
import { useAtomStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomStateValue';
import { useStore } from 'jotai';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CoreObjectNameSingular, SidePanelPages } from 'twenty-shared/types';

type PanelLayer = {
  fromKey: string;
  objectNameSingular: string;
  recordId: string;
  opener: NonNullable<ReturnType<typeof captureRecordPanelOpener>>;
};

type PanelEntry = {
  path: string;
  layers: PanelLayer[];
};

type StandaloneRecordPanelsProps = {
  children: ReactNode;
};

export const StandaloneRecordPanels = ({
  children,
}: StandaloneRecordPanelsProps) => {
  const root = useRef<HTMLDivElement>(null);
  const store = useStore();
  const sidePanelNavigationStack = useAtomStateValue(
    sidePanelNavigationStackState,
  );
  const { openRecordInSidePanel } = useOpenRecordInSidePanel();
  const { goBackFromSidePanel } = useSidePanelHistory();
  const navigate = useNavigate();
  const { pathname, search, hash, key, state } = useLocation();
  const path = pathname + search + hash;
  const entry: PanelEntry | undefined = state?.recordPanels;
  const target = entry?.path === path ? entry.layers : undefined;
  const [shown, setShown] = useState<{
    key: string;
    layers: PanelLayer[];
    pageIds: string[];
    entryFocus: (Element | null)[];
    leaving?: 'closed' | 'replaced';
  }>();
  const [initialPanelKey, setInitialPanelKey] = useState(
    target ? key : undefined,
  );
  const [returnTo, setReturnTo] = useState<{
    key: string;
    opener: PanelLayer['opener'] | { openRecordId: string };
    entryFocus?: Element | null;
  }>();
  const [awaitingPageCleanup, setAwaitingPageCleanup] = useState(
    target !== undefined,
  );

  useEffect(() => {
    setAwaitingPageCleanup(false);
  }, []);

  const activateChip: RecordPanelNavigation = (...args) => {
    const [trigger, activate] = args;
    const anchor =
      trigger instanceof HTMLElement
        ? trigger
        : root.current?.querySelector<HTMLButtonElement>(
            '[data-testid="listing-repair-' +
              CSS.escape(trigger.listingId) +
              '"] button[data-testid="' +
              CSS.escape(trigger.control) +
              '"]',
          );
    if (!anchor) return;
    const before = store.get(sidePanelNavigationStackState.atom);
    const nested =
      before.length === 1 && shown?.pageIds[0] === before[0].pageId;
    const opener =
      before.length === 0 || nested
        ? captureRecordPanelOpener(anchor, nested)
        : undefined;

    const mediaId = !(trigger instanceof HTMLElement)
      ? trigger.mediaId
      : pathname.startsWith('/object/listing/') &&
          opener?.rowId &&
          anchor instanceof HTMLAnchorElement &&
          anchor.pathname === '/object/media/' + opener.rowId
        ? opener.rowId
        : undefined;
    if (mediaId) {
      openRecordInSidePanel({ objectNameSingular: 'media', recordId: mediaId });
    } else {
      activate?.();
    }

    if (!opener) return;
    const after = store.get(sidePanelNavigationStackState.atom);
    const item = after.at(-1);
    if (
      after.length !== before.length + 1 ||
      item?.page !== SidePanelPages.ViewRecord
    )
      return;

    const instanceId = item.pageId;
    const recordId = store.get(
      viewableRecordIdComponentState.atomFamily({ instanceId }),
    );
    const objectNameSingular = store.get(
      viewableRecordNameSingularComponentState.atomFamily({ instanceId }),
    );
    if (
      !recordId ||
      !objectNameSingular ||
      (nested
        ? !['wish', 'call', 'listing'].includes(objectNameSingular)
        : mediaId
          ? objectNameSingular !== 'media'
          : objectNameSingular !== CoreObjectNameSingular.Person)
    )
      return;

    // The filename suppresses native mouse focus. Keep Escape off the draft
    // while the media panel loads its Open button.
    if (mediaId && opener.href) anchor.focus({ preventScroll: true });

    const layer = { fromKey: key, objectNameSingular, recordId, opener };
    const layers = nested ? [...shown.layers, layer] : [layer];
    navigate(
      { pathname, search, hash },
      {
        preventScrollReset: true,
        state: { ...state, recordPanels: { path, layers } },
      },
    );
  };

  useLayoutEffect(() => {
    if (awaitingPageCleanup || shown?.key === key || (!shown && !target))
      return;

    const active = root.current?.ownerDocument.activeElement ?? null;
    const current = store.get(sidePanelNavigationStackState.atom);
    const depth = target?.length ?? 0;
    const origin = shown?.layers[depth];
    const trackedPages =
      origin?.fromKey === key
        ? current.slice(0, shown?.layers.length)
        : current;
    const ownsStack = trackedPages.every(
      (item, index) => shown?.pageIds[index] === item.pageId,
    );
    if (ownsStack && current.length > depth) {
      for (let index = current.length; index > depth; index--) {
        goBackFromSidePanel();
      }
    }

    if (target && current.length < depth && ownsStack && !shown?.leaving) {
      for (const { recordId, objectNameSingular } of target.slice(
        current.length,
      )) {
        openRecordInSidePanel({ recordId, objectNameSingular });
      }
    }

    const pages = store.get(sidePanelNavigationStackState.atom).slice(0, depth);
    const matches = pages.every(
      ({ page, pageId }, index) =>
        page === SidePanelPages.ViewRecord &&
        store.get(
          viewableRecordIdComponentState.atomFamily({ instanceId: pageId }),
        ) === target?.[index].recordId,
    );
    setShown(
      target && matches
        ? {
            key,
            layers: target,
            pageIds: pages.map((item) => item.pageId),
            entryFocus: target.map((layer, index) =>
              shown && shown.layers.at(index)?.fromKey === layer.fromKey
                ? shown.entryFocus[index]
                : active,
            ),
          }
        : undefined,
    );
    const top = target?.at(-1);
    const mediaLink =
      top?.objectNameSingular === 'media' &&
      active instanceof HTMLAnchorElement &&
      active.href === top.opener.href;
    if (
      matches &&
      top &&
      ((ownsStack && initialPanelKey === key) || mediaLink)
    ) {
      setReturnTo({
        key,
        opener: { openRecordId: top.recordId },
        entryFocus: mediaLink ? active : undefined,
      });
    } else if (
      ownsStack &&
      shown?.leaving !== 'replaced' &&
      origin?.fromKey === key
    ) {
      setReturnTo({
        key,
        opener: origin.opener,
        entryFocus: shown?.entryFocus[depth],
      });
    } else {
      setReturnTo(undefined);
    }
    setInitialPanelKey(undefined);
  }, [
    awaitingPageCleanup,
    initialPanelKey,
    goBackFromSidePanel,
    key,
    openRecordInSidePanel,
    shown,
    store,
    target,
  ]);

  useLayoutEffect(() => {
    if (returnTo?.key === key && root.current) {
      return restoreRecordPanelOpener(
        root.current,
        returnTo.opener,
        target !== undefined,
        returnTo.entryFocus,
      );
    }
  }, [key, returnTo, target]);

  useLayoutEffect(() => {
    if (shown?.key !== key || shown.leaving) return;

    const changed = shown.pageIds.findIndex(
      (id, index) => sidePanelNavigationStack.at(index)?.pageId !== id,
    );
    const retained = changed === -1 ? shown.pageIds.length : changed;
    const dismissed = shown.layers.length - retained;

    if (dismissed > 0) {
      const leaving =
        sidePanelNavigationStack.length > retained ? 'replaced' : 'closed';
      setShown({ ...shown, leaving });
      navigate(-dismissed);
    }
  }, [key, navigate, shown, sidePanelNavigationStack]);

  return (
    <RecordPanelNavigationContext.Provider value={activateChip}>
      <PageContainer ref={root}>{children}</PageContainer>
    </RecordPanelNavigationContext.Provider>
  );
};
