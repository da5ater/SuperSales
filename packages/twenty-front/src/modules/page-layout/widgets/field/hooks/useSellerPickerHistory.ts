import { useLayoutRenderingContext } from '@/ui/layout/contexts/LayoutRenderingContext';
import { DropdownComponentInstanceContext } from '@/ui/layout/dropdown/contexts/DropdownComponentInstanceContext';
import { useCloseDropdown } from '@/ui/layout/dropdown/hooks/useCloseDropdown';
import { useOpenDropdown } from '@/ui/layout/dropdown/hooks/useOpenDropdown';
import { useToggleDropdown } from '@/ui/layout/dropdown/hooks/useToggleDropdown';
import { useAvailableComponentInstanceIdOrThrow } from '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow';
import { useLayoutEffect, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import { AppPath, CoreObjectNameSingular } from 'twenty-shared/types';

const captureScroll = (button: HTMLButtonElement) => {
  const offsets = [];

  for (let node = button.parentElement; node; node = node.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) {
      offsets.push({ node, top: node.scrollTop, left: node.scrollLeft });
    }
  }

  return offsets;
};

type SellerPickerEntry = {
  dropdownId: string;
  url: string;
  fromKey: string;
};

type PickerSession =
  | {
      status: 'open';
      button: HTMLButtonElement;
      fromKey: string;
      offsets: ReturnType<typeof captureScroll>;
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

  const togglePicker = () => {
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
          sellerPicker: { dropdownId, url, fromKey: key },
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

      for (const { node, top, left } of session.offsets) {
        node.scrollTop = top;
        node.scrollLeft = left;
      }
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
