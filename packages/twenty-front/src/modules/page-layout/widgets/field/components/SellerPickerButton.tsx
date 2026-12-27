import { sellerSaveStatusFamilyState } from '@/page-layout/widgets/field/states/sellerSaveStatusFamilyState';
import { DropdownOnToggleEffect } from '@/ui/layout/dropdown/components/DropdownOnToggleEffect';
import { useAtomFamilyStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomFamilyStateValue';
import { useLingui } from '@lingui/react/macro';
import { css } from '@linaria/core';
import { styled } from '@linaria/react';
import { useRef } from 'react';
import { Button } from 'twenty-ui/input';
import { themeCssVariables } from 'twenty-ui/theme-constants';

const sellerButtonClass = css`
  &:enabled {
    color: ${themeCssVariables.color.blue11};
  }

  &:enabled:focus-visible {
    outline: 2px solid ${themeCssVariables.font.color.primary};
    outline-offset: -2px;
  }
`;

const StyledSellerAction = styled.div`
  align-items: center;
  color: ${themeCssVariables.font.color.primary};
  display: flex;
  font-size: ${themeCssVariables.font.size.sm};
  gap: ${themeCssVariables.spacing[2]};
  white-space: nowrap;
`;

type SellerPickerButtonProps = {
  recordId: string;
  hasSeller: boolean;
};

export const SellerPickerButton = ({
  recordId,
  hasSeller,
}: SellerPickerButtonProps) => {
  const { i18n } = useLingui();
  const isEnglish = i18n.locale === 'en';
  const sellerButtonRef = useRef<HTMLButtonElement>();
  const sellerSaveStatus = useAtomFamilyStateValue(
    sellerSaveStatusFamilyState,
    recordId,
  );
  const isSaving = sellerSaveStatus === 'saving';

  const restoreSellerButtonFocus = () => {
    const button = sellerButtonRef.current;
    sellerButtonRef.current = undefined;

    if (
      button?.isConnected &&
      !button.disabled &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    ) {
      button.focus({ preventScroll: true });
    }
  };

  const sellerButtonTitle = isEnglish
    ? hasSeller
      ? 'Change seller'
      : 'Choose seller'
    : hasSeller
      ? 'غيّر البائع'
      : 'اختار البائع';

  const title = isSaving
    ? isEnglish
      ? 'Saving…'
      : 'بنحفظ…'
    : sellerButtonTitle;

  return (
    <StyledSellerAction
      aria-live="polite"
      aria-disabled={isSaving}
      onClick={(event) => {
        if (
          !(
            event.target instanceof Node &&
            sellerButtonRef.current?.contains(event.target)
          )
        ) {
          event.stopPropagation();
        }
      }}
    >
      {sellerSaveStatus === 'failed' && (
        <span role="alert">
          {isEnglish ? 'Could not confirm save' : 'مقدرناش نتأكد من الحفظ'}
        </span>
      )}
      <Button
        className={sellerButtonClass}
        onClick={(event) => {
          if (isSaving) {
            event.stopPropagation();
            return;
          }

          sellerButtonRef.current = event.currentTarget;
        }}
        type="button"
        ariaLabel={title}
        title={title}
        accent="blue"
        variant="secondary"
      />
      <DropdownOnToggleEffect onDropdownClose={restoreSellerButtonFocus} />
    </StyledSellerAction>
  );
};
