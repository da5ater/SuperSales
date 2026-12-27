import { styled } from '@linaria/react';
import { useEffect, useRef } from 'react';
import { Button } from 'twenty-ui/input';
import { themeCssVariables } from 'twenty-ui/theme-constants';

import { singleRecordPickerSearchFilterComponentState } from '@/object-record/record-picker/single-record-picker/states/singleRecordPickerSearchFilterComponentState';
import { getSingleRecordPickerSelectableListId } from '@/object-record/record-picker/single-record-picker/utils/getSingleRecordPickerSelectableListId';
import { type RecordPickerSearchFeedback } from '@/object-record/record-picker/types/RecordPickerSearchFeedback';
import { DropdownMenuSearchInput } from '@/ui/layout/dropdown/components/DropdownMenuSearchInput';
import { useSelectableList } from '@/ui/layout/selectable-list/hooks/useSelectableList';
import { useAtomComponentState } from '@/ui/utilities/state/jotai/hooks/useAtomComponentState';

const StyledSearch = styled.div`
  input::placeholder {
    color: ${themeCssVariables.font.color.secondary};
    opacity: 1;
  }

  button:enabled {
    color: ${themeCssVariables.color.blue11};
  }

  input:focus-visible,
  button:focus-visible {
    outline: 2px solid ${themeCssVariables.font.color.primary};
    outline-offset: -2px;
  }
`;

const StyledFeedback = styled.div`
  align-items: start;
  color: ${themeCssVariables.font.color.primary};
  display: flex;
  flex-direction: column;
  font-size: ${themeCssVariables.font.size.sm};
  gap: ${themeCssVariables.spacing[2]};
  line-height: 1.5;
  padding: ${themeCssVariables.spacing[2]};
`;

type SingleRecordPickerSearchWithFeedbackProps = {
  instanceId: string;
  labels: RecordPickerSearchFeedback;
  loading: boolean;
  retry?: () => void;
};

export const SingleRecordPickerSearchWithFeedback = ({
  instanceId,
  labels,
  loading,
  retry,
}: SingleRecordPickerSearchWithFeedbackProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [singleRecordPickerSearchFilter, setSingleRecordPickerSearchFilter] =
    useAtomComponentState(
      singleRecordPickerSearchFilterComponentState,
      instanceId,
    );
  const { resetSelectedItem } = useSelectableList(
    getSingleRecordPickerSelectableListId(instanceId),
  );

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    return resetSelectedItem;
  }, [resetSelectedItem]);

  return (
    <StyledSearch>
      <DropdownMenuSearchInput
        ref={inputRef}
        value={singleRecordPickerSearchFilter}
        onChange={(event) => {
          resetSelectedItem();
          setSingleRecordPickerSearchFilter(event.currentTarget.value);
        }}
      />
      {loading ? (
        <StyledFeedback role="status">{labels.searching}</StyledFeedback>
      ) : retry ? (
        <StyledFeedback>
          <span role="alert">{labels.error}</span>
          <Button
            type="button"
            variant="secondary"
            accent="blue"
            title={labels.retry}
            ariaLabel={labels.retry}
            onClick={() => {
              inputRef.current?.focus({ preventScroll: true });
              retry();
            }}
          />
        </StyledFeedback>
      ) : null}
    </StyledSearch>
  );
};
