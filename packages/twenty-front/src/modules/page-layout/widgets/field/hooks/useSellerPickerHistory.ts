import { useLayoutRenderingContext } from '@/ui/layout/contexts/LayoutRenderingContext';
import { DropdownComponentInstanceContext } from '@/ui/layout/dropdown/contexts/DropdownComponentInstanceContext';
import { useCloseDropdown } from '@/ui/layout/dropdown/hooks/useCloseDropdown';
import { useOpenDropdown } from '@/ui/layout/dropdown/hooks/useOpenDropdown';
import { useToggleDropdown } from '@/ui/layout/dropdown/hooks/useToggleDropdown';
import { useAvailableComponentInstanceIdOrThrow } from '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow';
import { type MouseEvent, useLayoutEffect, useRef, useState } from 'react';
import {
  matchPath,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { AppPath, CoreObjectNameSingular } from 'twenty-shared/types';

type ScrollOffset = { top: number; left: number };

const scrollParents = (button: HTMLButtonElement) => {
  const parents = [];

  for (let node = button.parentElement; node; node = node.parentElement) {
    if (
      node.id.startsWith('scroll-wrapper-') ||
      /^(auto|scroll)$/.test(getComputedStyle(node).overflowY)
    ) {
      parents.push(node);
    }
  }

  return parents;
};

const captureScroll = (button: HTMLButtonElement): ScrollOffset[] =>
  scrollParents(button).map((node) => ({
    top: node.scrollTop,
    left: node.scrollLeft,
  }));

const restoreScroll = (button: HTMLButtonElement, offsets: ScrollOffset[]) => {
  scrollParents(button).forEach((node, index) => {
    const offset = offsets.at(index);
    if (offset !== undefined) {
      node.scrollTop = offset.top;
      node.scrollLeft = offset.left;
    }

    const bounds = node.getBoundingClientRect();
    const top = Math.max(0, bounds.top);
    const bottom = Math.min(window.innerHeight, bounds.bottom);
    if (bottom <= top) return;

    const control = button.getBoundingClientRect();
    if (control.top < top) {
      node.scrollTop += control.top - top;
    } else if (control.bottom > bottom) {
      node.scrollTop += control.bottom - bottom;
    }
  });
};

type SellerPickerEntry = {
  dropdownId: string;
  url: string;
  fromKey: string;
  offsets?: ScrollOffset[];
};

type PickerSession =
  | {
      status: 'open';
      button: HTMLButtonElement;
      fromKey: string;
      offsets: ScrollOffset[];
    }
  | { status: 'closing'; fromKey: string; reopen: boolean };

export const useSellerPickerHistory = (recordId: string, isSaving: boolean) => {
  const { isInSidePanel } = useLayoutRenderingContext();
  const dropdownId = useAvailableComponentInstanceIdOrThrow(
    DropdownComponentInstanceContext,
  );
  const { openDropdown } = useOpenDropdown();
  const { closeDropdown } = useCloseDropdown();
  const { toggleDropdown } = useToggleDropdown();
  const navigate = useNavigate();
  const isTraversal = useNavigationType() === 'POP';
  const { pathname, search, hash, state, key } = useLocation();
  const record = matchPath(AppPath.RecordShowPage, pathname)?.params;
  const isRoutedBuyer =
    !isInSidePanel &&
    record?.objectNameSingular === CoreObjectNameSingular.Person &&
    record.objectRecordId === recordId;
  const url = pathname + search + hash;
  const entry: SellerPickerEntry | undefined = state?.sellerPicker;
  const ownsEntry =
    isRoutedBuyer && entry?.dropdownId === dropdownId && entry.url === url;
  const actionRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<PickerSession>();

  const togglePicker = (event: MouseEvent<HTMLButtonElement>) => {
    if (isSaving) return;

    if (!isRoutedBuyer || ownsEntry) {
      if (session?.status === 'closing') {
        setSession({ ...session, reopen: true });
      } else {
        toggleDropdown();
      }
      return;
    }

    navigate(
      { pathname, search, hash },
      {
        preventScrollReset: true,
        state: {
          ...state,
          sellerPicker: {
            dropdownId,
            url,
            fromKey: key,
            offsets: captureScroll(event.currentTarget),
          },
        },
      },
    );
  };

  useLayoutEffect(() => () => closeDropdown(), [closeDropdown]);

  useLayoutEffect(() => {
    if (!ownsEntry) {
      if (session?.status === 'open') {
        closeDropdown();
      } else if (session?.status === 'closing') {
        setSession(undefined);
        if (session.reopen && session.fromKey === key) {
          navigate(1);
        }
      }
      return;
    }

    if (session) return;

    if (isSaving) {
      setSession({ status: 'closing', fromKey: entry.fromKey, reopen: false });
      return;
    }

    const button = actionRef.current?.querySelector('button');
    if (!button || button.disabled) return;

    if (isTraversal) {
      restoreScroll(button, entry.offsets ?? []);
    }

    setSession({
      status: 'open',
      button,
      fromKey: entry.fromKey,
      offsets: captureScroll(button),
    });
    openDropdown();
  }, [
    closeDropdown,
    entry,
    isSaving,
    isTraversal,
    key,
    navigate,
    openDropdown,
    ownsEntry,
    session,
  ]);

  const isClosing = session?.status === 'closing';

  useLayoutEffect(() => {
    if (isClosing && ownsEntry) {
      navigate(-1);
    }
  }, [isClosing, navigate, ownsEntry]);

  const onPickerClose = () => {
    if (session?.status === 'closing') return;

    if (session && ownsEntry) {
      setSession({
        status: 'closing',
        fromKey: session.fromKey,
        reopen: false,
      });
    } else if (session) {
      setSession(undefined);
      if (key !== session.fromKey) return;

      restoreScroll(session.button, session.offsets);
    }

    const button =
      session?.button ?? actionRef.current?.querySelector('button');
    if (
      button?.isConnected &&
      !button.disabled &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    ) {
      button.focus({ preventScroll: true });
    }
  };

  return { actionRef, togglePicker, onPickerClose };
};
