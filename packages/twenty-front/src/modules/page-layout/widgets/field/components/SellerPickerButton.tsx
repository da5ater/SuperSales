import { useSellerPickerHistory } from '@/page-layout/widgets/field/hooks/useSellerPickerHistory';
import { sellerSaveStatusFamilyState } from '@/page-layout/widgets/field/states/sellerSaveStatusFamilyState';
import { DropdownOnToggleEffect } from '@/ui/layout/dropdown/components/DropdownOnToggleEffect';
import { useAtomFamilyStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomFamilyStateValue';
import { useLingui } from '@lingui/react/macro';
import { css } from '@linaria/core';
import { styled } from '@linaria/react';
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
  const sellerSaveStatus = useAtomFamilyStateValue(
    sellerSaveStatusFamilyState,
    recordId,
  );
  const isSaving = sellerSaveStatus === 'saving';

  const { actionRef, togglePicker, onPickerClose } = useSellerPickerHistory(
    recordId,
    isSaving,
  );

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
      ref={actionRef}
      onClick={(event) => event.stopPropagation()}
    >
      {sellerSaveStatus === 'failed' && (
        <span role="alert">
          {isEnglish ? 'Could not confirm save' : 'مقدرناش نتأكد من الحفظ'}
        </span>
      )}
      <Button
        className={sellerButtonClass}
        onClick={togglePicker}
        type="button"
        ariaLabel={title}
        title={title}
        accent="blue"
        variant="secondary"
      />
      <DropdownOnToggleEffect onDropdownClose={onPickerClose} />
    </StyledSellerAction>
  );
};
