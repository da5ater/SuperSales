import { useObjectMetadataItems } from '@/object-metadata/hooks/useObjectMetadataItems';
import { useObjectPermissions } from '@/object-record/hooks/useObjectPermissions';
import { SingleRecordPickerLoadingEffect } from '@/object-record/record-picker/single-record-picker/components/SingleRecordPickerLoadingEffect';
import {
  SingleRecordPickerMenuItems,
  type SingleRecordPickerMenuItemsProps,
} from '@/object-record/record-picker/single-record-picker/components/SingleRecordPickerMenuItems';
import { SingleRecordPickerSearchWithFeedback } from '@/object-record/record-picker/single-record-picker/components/SingleRecordPickerSearchWithFeedback';
import { useSingleRecordPickerRecords } from '@/object-record/record-picker/single-record-picker/hooks/useSingleRecordPickerRecords';
import { useSingleRecordPickerSearch } from '@/object-record/record-picker/single-record-picker/hooks/useSingleRecordPickerSearch';
import { SingleRecordPickerComponentInstanceContext } from '@/object-record/record-picker/single-record-picker/states/contexts/SingleRecordPickerComponentInstanceContext';
import { singleRecordPickerSearchFilterComponentState } from '@/object-record/record-picker/single-record-picker/states/singleRecordPickerSearchFilterComponentState';
import { type RecordPickerLayoutDirection } from '@/object-record/record-picker/types/RecordPickerLayoutDirection';
import { type RecordPickerSearchFeedback } from '@/object-record/record-picker/types/RecordPickerSearchFeedback';
import { CreateNewButton } from '@/ui/input/relation-picker/components/CreateNewButton';
import { DropdownMenuItemsContainer } from '@/ui/layout/dropdown/components/DropdownMenuItemsContainer';
import { DropdownMenuSearchInput } from '@/ui/layout/dropdown/components/DropdownMenuSearchInput';
import { DropdownMenuSeparator } from '@/ui/layout/dropdown/components/DropdownMenuSeparator';
import { useAvailableComponentInstanceIdOrThrow } from '@/ui/utilities/state/component-state/hooks/useAvailableComponentInstanceIdOrThrow';
import { useAtomComponentStateValue } from '@/ui/utilities/state/jotai/hooks/useAtomComponentStateValue';
import { isDefined } from 'twenty-shared/utils';
import { t } from '@lingui/core/macro';
import { IconPlus } from 'twenty-ui/display';

export type SingleRecordPickerMenuItemsWithSearchProps = {
  excludedRecordIds?: string[];
  searchFeedback?: RecordPickerSearchFeedback;
  onCreate?: ((searchInput?: string) => void) | (() => void);
  objectNameSingulars: string[];
  recordPickerInstanceId?: string;
  layoutDirection?: RecordPickerLayoutDirection;
  focusId: string;
} & Pick<
  SingleRecordPickerMenuItemsProps,
  'EmptyIcon' | 'emptyLabel' | 'onCancel' | 'onMorphItemSelected'
>;

export const SingleRecordPickerMenuItemsWithSearch = ({
  EmptyIcon,
  emptyLabel,
  excludedRecordIds,
  searchFeedback,
  onCancel,
  onCreate,
  onMorphItemSelected,
  objectNameSingulars,
  layoutDirection = 'search-bar-on-top',
  focusId,
}: SingleRecordPickerMenuItemsWithSearchProps) => {
  const { handleSearchFilterChange } = useSingleRecordPickerSearch();

  const recordPickerInstanceId = useAvailableComponentInstanceIdOrThrow(
    SingleRecordPickerComponentInstanceContext,
  );

  const singleRecordPickerSearchFilter = useAtomComponentStateValue(
    singleRecordPickerSearchFilterComponentState,
    recordPickerInstanceId,
  );

  const { pickableMorphItems, loading, retry } = useSingleRecordPickerRecords({
    showErrorSnackBar: !searchFeedback,
    objectNameSingulars,
    excludedRecordIds,
  });

  const { objectMetadataItems: allObjectMetadataItems } =
    useObjectMetadataItems();
  const objectMetadataItems = allObjectMetadataItems.filter(
    (objectMetadataItem) =>
      objectNameSingulars.includes(objectMetadataItem.nameSingular),
  );

  const { objectPermissionsByObjectMetadataId } = useObjectPermissions();

  const hasUpdatePermissions = objectMetadataItems.every(
    (objectMetadataItem) =>
      objectPermissionsByObjectMetadataId[objectMetadataItem.id]
        ?.canUpdateObjectRecords,
  );

  const showResults = !searchFeedback || (!loading && !retry);
  const visibleItems = searchFeedback
    ? pickableMorphItems.filter((item) => item.isMatchingSearchFilter)
    : pickableMorphItems;

  const handleCreateNew = () => {
    onCreate?.(singleRecordPickerSearchFilter);
  };

  return (
    <>
      {!searchFeedback && <SingleRecordPickerLoadingEffect loading={loading} />}
      {showResults && layoutDirection === 'search-bar-on-bottom' && (
        <>
          {isDefined(onCreate) && hasUpdatePermissions && (
            <>
              <DropdownMenuItemsContainer scrollable={false}>
                <CreateNewButton
                  onClick={handleCreateNew}
                  LeftIcon={IconPlus}
                  text={t`Add New`}
                />
              </DropdownMenuItemsContainer>
              <DropdownMenuSeparator />
            </>
          )}

          <DropdownMenuItemsContainer hasMaxHeight>
            <SingleRecordPickerMenuItems
              focusId={focusId}
              pickableMorphItems={visibleItems}
              onMorphItemSelected={onMorphItemSelected}
              {...{
                EmptyIcon,
                emptyLabel,
                onCancel,
              }}
            />
          </DropdownMenuItemsContainer>
          <DropdownMenuSeparator />
        </>
      )}
      {searchFeedback ? (
        <SingleRecordPickerSearchWithFeedback
          instanceId={recordPickerInstanceId}
          labels={searchFeedback}
          loading={loading}
          retry={retry}
        />
      ) : (
        <DropdownMenuSearchInput
          onChange={handleSearchFilterChange}
          autoFocus
          role="combobox"
        />
      )}
      {showResults && layoutDirection === 'search-bar-on-top' && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItemsContainer hasMaxHeight>
            <SingleRecordPickerMenuItems
              focusId={focusId}
              pickableMorphItems={visibleItems}
              onMorphItemSelected={onMorphItemSelected}
              {...{
                EmptyIcon,
                emptyLabel,
                onCancel,
              }}
            />
          </DropdownMenuItemsContainer>
          {isDefined(onCreate) && hasUpdatePermissions && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItemsContainer scrollable={false}>
                <CreateNewButton
                  onClick={handleCreateNew}
                  LeftIcon={IconPlus}
                  text={t`Add New`}
                />
              </DropdownMenuItemsContainer>
            </>
          )}
        </>
      )}
    </>
  );
};
