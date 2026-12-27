import { RecordPanelNavigationContext } from '@/page-layout/contexts/RecordPanelNavigationContext';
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
  type PropsWithChildren,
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

export const StandaloneRecordPanels = ({ children }: PropsWithChildren) => {
  const root = useRef<HTMLDivElement>(null);
  const store = useStore();
  const stack = useAtomStateValue(sidePanelNavigationStackState);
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
    leaving?: boolean;
  }>();
  const [returnTo, setReturnTo] = useState<PanelLayer>();

  const activateChip = (anchor: HTMLElement, activate: () => void) => {
    const before = store.get(sidePanelNavigationStackState.atom);
    const nested =
      before.length === 1 && shown?.pageIds[0] === before[0].pageId;
    const opener =
      before.length === 0 || nested
        ? captureRecordPanelOpener(anchor, nested)
        : undefined;

    activate();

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
      objectNameSingular !== (nested ? 'wish' : CoreObjectNameSingular.Person)
    )
      return;

    const layer = { fromKey: key, objectNameSingular, recordId, opener };
    const layers = nested && shown ? [...shown.layers, layer] : [layer];
    navigate(
      { pathname, search, hash },
      {
        preventScrollReset: true,
        state: { ...state, recordPanels: { path, layers } },
      },
    );
  };

  useLayoutEffect(() => {
    if (shown?.key === key || (!shown && !target)) return;

    const current = store.get(sidePanelNavigationStackState.atom);
    const depth = target?.length ?? 0;
    const origin = shown?.layers[depth];
    const ownsStack = current.every(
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
        ? { key, layers: target, pageIds: pages.map((item) => item.pageId) }
        : undefined,
    );
    setReturnTo(ownsStack && origin?.fromKey === key ? origin : undefined);
  }, [goBackFromSidePanel, key, openRecordInSidePanel, shown, store, target]);

  useLayoutEffect(() => {
    if (returnTo?.fromKey === key && root.current) {
      return restoreRecordPanelOpener(root.current, returnTo.opener);
    }
  }, [key, returnTo]);

  const dismissed =
    shown?.key === key &&
    stack.every((item, index) => item.pageId === shown.pageIds[index])
      ? shown.layers.length - stack.length
      : 0;

  useLayoutEffect(() => {
    if (shown && !shown.leaving && dismissed > 0) {
      setShown({ ...shown, leaving: true });
      navigate(-dismissed);
    }
  }, [dismissed, navigate, shown]);

  return (
    <RecordPanelNavigationContext.Provider value={activateChip}>
      <PageContainer ref={root}>{children}</PageContainer>
    </RecordPanelNavigationContext.Provider>
  );
};
