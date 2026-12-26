import { useObjectMetadataItems } from '@/object-metadata/hooks/useObjectMetadataItems';
import { RecordDetailMorphRelationSectionDropdown } from '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailMorphRelationSectionDropdown';
import { RecordDetailRelationSectionDropdown } from '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailRelationSectionDropdown';
import {
  FieldContext,
  type GenericFieldContextType,
} from '@/object-record/record-field/ui/contexts/FieldContext';
import {
  FieldInputEventContext,
  type FieldInputEvent,
} from '@/object-record/record-field/ui/contexts/FieldInputEventContext';
import { usePersistField } from '@/object-record/record-field/ui/hooks/usePersistField';
import { type FieldDefinition } from '@/object-record/record-field/ui/types/FieldDefinition';
import {
  type FieldMorphRelationMetadata,
  type FieldRelationMetadata,
} from '@/object-record/record-field/ui/types/FieldMetadata';
import { isFieldMorphRelation } from '@/object-record/record-field/ui/types/guards/isFieldMorphRelation';
import { recordStoreFamilySelector } from '@/object-record/record-store/states/selectors/recordStoreFamilySelector';
import { DropdownOnToggleEffect } from '@/ui/layout/dropdown/components/DropdownOnToggleEffect';
import { useAtomFamilySelectorValue } from '@/ui/utilities/state/jotai/hooks/useAtomFamilySelectorValue';
import { useLingui } from '@lingui/react/macro';
import { css } from '@linaria/core';
import { styled } from '@linaria/react';
import { useRef } from 'react';
import { CoreObjectNameSingular } from 'twenty-shared/types';
import { CustomError, isDefined } from 'twenty-shared/utils';
import { IconPencil, IconPlus } from 'twenty-ui/display';
import { Button, LightIconButton } from 'twenty-ui/input';
import { themeCssVariables } from 'twenty-ui/theme-constants';
import { RelationType } from '~/generated-metadata/graphql';

type FieldWidgetRelationEditActionProps = {
  fieldDefinition:
    | FieldDefinition<FieldRelationMetadata>
    | FieldDefinition<FieldMorphRelationMetadata>;
  recordId: string;
};

const sellerButtonClass = css`
  &:enabled {
    color: ${themeCssVariables.color.blue11};
  }

  &:enabled:focus-visible {
    outline: 2px solid ${themeCssVariables.font.color.primary};
    outline-offset: -2px;
  }
`;

const StyledEditButtonWrapper = styled.div`
  opacity: 1;
  pointer-events: auto;
`;

export const FieldWidgetRelationEditAction = ({
  fieldDefinition,
  recordId,
}: FieldWidgetRelationEditActionProps) => {
  const sellerButtonRef = useRef<HTMLButtonElement>();
  const { i18n } = useLingui();
  const { objectMetadataItems } = useObjectMetadataItems();
  const objectMetadataItem = objectMetadataItems.find(
    (item) =>
      item.nameSingular === fieldDefinition.metadata.objectMetadataNameSingular,
  );

  if (!objectMetadataItem) {
    throw new CustomError(
      'Object metadata item not found',
      'OBJECT_METADATA_ITEM_NOT_FOUND',
    );
  }

  const persistField = usePersistField({
    objectMetadataItemId: objectMetadataItem.id,
  });

  const handleSubmit: FieldInputEvent = ({ newValue }) => {
    persistField({
      recordId,
      fieldDefinition,
      valueToPersist: newValue,
    });
  };

  const isSellerLink =
    objectMetadataItem.nameSingular === CoreObjectNameSingular.Person &&
    fieldDefinition.metadata.fieldName === 'sellFirstLead';

  const isEnglish = i18n.locale === 'en';

  const fieldContextValue = {
    recordId,
    fieldDefinition,
    isLabelIdentifier: false,
    isRecordFieldReadOnly: false,
    relationSearchFeedback: isSellerLink
      ? {
          searching: isEnglish ? 'Searching for sellers…' : 'بندور على البائع…',
          error: isEnglish
            ? 'Could not load sellers.'
            : 'مقدرناش نحمّل البائعين.',
          retry: isEnglish ? 'Try again' : 'حاول تاني',
        }
      : undefined,
  } satisfies GenericFieldContextType;

  const isMorphRelation = isFieldMorphRelation(fieldDefinition);

  const relationValue = useAtomFamilySelectorValue(recordStoreFamilySelector, {
    recordId,
    fieldName: fieldDefinition.metadata.fieldName,
  });

  const hasAtLeastOneRelationRecord = Array.isArray(relationValue)
    ? relationValue.length > 0
    : isDefined(relationValue);

  const triggerIcon =
    fieldDefinition.metadata.relationType === RelationType.MANY_TO_ONE ||
    hasAtLeastOneRelationRecord
      ? IconPencil
      : IconPlus;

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

  const dropdownTriggerClickableComponent = isSellerLink ? (
    <>
      <Button
        key={recordId}
        className={sellerButtonClass}
        onClick={(event) => {
          sellerButtonRef.current = event.currentTarget;
        }}
        type="button"
        title={
          isEnglish
            ? hasAtLeastOneRelationRecord
              ? 'Change seller'
              : 'Choose seller'
            : hasAtLeastOneRelationRecord
              ? 'غيّر البائع'
              : 'اختار البائع'
        }
        accent="blue"
        variant="secondary"
      />
      <DropdownOnToggleEffect onDropdownClose={restoreSellerButtonFocus} />
    </>
  ) : (
    <StyledEditButtonWrapper>
      <LightIconButton Icon={triggerIcon} accent="secondary" />
    </StyledEditButtonWrapper>
  );

  return (
    <FieldContext.Provider value={fieldContextValue}>
      <FieldInputEventContext.Provider value={{ onSubmit: handleSubmit }}>
        {isMorphRelation ? (
          <RecordDetailMorphRelationSectionDropdown
            loading={false}
            dropdownTriggerClickableComponent={
              dropdownTriggerClickableComponent
            }
          />
        ) : (
          <RecordDetailRelationSectionDropdown
            loading={false}
            dropdownTriggerClickableComponent={
              dropdownTriggerClickableComponent
            }
          />
        )}
      </FieldInputEventContext.Provider>
    </FieldContext.Provider>
  );
};
