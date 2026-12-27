import { DropdownComponentInstanceContext } from '@/ui/layout/dropdown/contexts/DropdownComponentInstanceContext';
import { useCloseDropdown } from '@/ui/layout/dropdown/hooks/useCloseDropdown';
import { useOpenDropdown } from '@/ui/layout/dropdown/hooks/useOpenDropdown';
import { useAvailableComponentInstanceIdOrThrow } from '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow';
import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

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

export const useSellerPickerHistory = (isSaving: boolean) => {
  const dropdownId = useAvailableComponentInstanceIdOrThrow(
    DropdownComponentInstanceContext,
  );
  const { openDropdown } = useOpenDropdown();
  const { closeDropdown } = useCloseDropdown();
  const navigate = useNavigate();
  const { pathname, search, hash, state, key } = useLocation();
  const url = pathname + search + hash;
  const entry: SellerPickerEntry | undefined = state?.sellerPicker;
  const ownsEntry = entry?.dropdownId === dropdownId && entry.url === url;
  const actionRef = useRef<HTMLDivElement>(null);
  const opener = useRef<{
    button: HTMLButtonElement;
    fromKey: string;
    offsets: ReturnType<typeof captureScroll>;
  }>();
  const pendingClose = useRef<{ fromKey: string; reopen: boolean }>();

  const togglePicker = () => {
    if (isSaving) return;

    if (ownsEntry) {
      if (pendingClose.current) {
        pendingClose.current.reopen = true;
      } else {
        closeDropdown();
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

  useLayoutEffect(() => {
    if (!ownsEntry) {
      const closing = pendingClose.current;
      pendingClose.current = undefined;
      if (closing?.reopen && closing.fromKey === key) {
        navigate(1);
      }
      return;
    }

    if (isSaving || pendingClose.current) return;

    const button = actionRef.current?.querySelector('button');
    if (!button || button.disabled) return;

    opener.current = {
      button,
      fromKey: entry.fromKey,
      offsets: captureScroll(button),
    };
    openDropdown();

    return () => closeDropdown();
  }, [closeDropdown, entry, isSaving, key, navigate, openDropdown, ownsEntry]);

  const onPickerClose = () => {
    const origin = opener.current;
    opener.current = undefined;
    if (!origin) return;

    if (ownsEntry) {
      pendingClose.current = { fromKey: origin.fromKey, reopen: false };
      navigate(-1);
    } else if (key === origin.fromKey) {
      for (const { node, top, left } of origin.offsets) {
        node.scrollTop = top;
        node.scrollLeft = left;
      }
    } else {
      return;
    }

    const { button } = origin;
    if (
      button.isConnected &&
      !button.disabled &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    ) {
      button.focus({ preventScroll: true });
    }
  };

  return { actionRef, togglePicker, onPickerClose };
};
