import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { ThemeProvider } from 'twenty-ui/theme-constants';

import { RecordFieldsScopeContextProvider } from '@/object-record/record-field-list/contexts/RecordFieldsScopeContext';
import { searchRecordStoreFamilyState } from '@/object-record/record-picker/multiple-record-picker/states/searchRecordStoreComponentFamilyState';
import { recordStoreFamilyState } from '@/object-record/record-store/states/recordStoreFamilyState';
import { FieldWidgetRelationEditAction } from '@/page-layout/widgets/field/components/FieldWidgetRelationEditAction';
import { FieldMetadataType, RelationType } from '~/generated-metadata/graphql';

const person = {
  id: 'person',
  nameSingular: 'person',
  fields: [
    { id: 'seller', name: 'sellFirstLead' },
    { id: 'buyers', name: 'buyers' },
  ],
};
const persistField = jest.fn();

jest.mock('@/object-metadata/hooks/useObjectMetadataItems', () => ({
  useObjectMetadataItems: () => ({ objectMetadataItems: [person] }),
}));
jest.mock('@/object-metadata/hooks/useObjectMetadataItem', () => ({
  useObjectMetadataItem: () => ({ objectMetadataItem: person }),
}));
jest.mock('@/object-record/hooks/useObjectPermissions', () => ({
  useObjectPermissions: () => ({ objectPermissionsByObjectMetadataId: {} }),
}));
jest.mock('@/object-record/read-only/hooks/useIsRecordReadOnly', () => ({
  useIsRecordReadOnly: () => false,
}));
jest.mock('@/object-record/record-field/ui/hooks/usePersistField', () => ({
  usePersistField: () => persistField,
}));
jest.mock(
  '@/object-record/record-field/ui/meta-types/input/hooks/useAddNewRecordAndOpenSidePanel',
  () => ({ useAddNewRecordAndOpenSidePanel: () => ({}) }),
);
jest.mock(
  '@/object-record/record-picker/single-record-picker/hooks/useSingleRecordPickerOpen',
  () => ({
    useSingleRecordPickerOpen: () => ({ openSingleRecordPicker: jest.fn() }),
  }),
);
jest.mock(
  '@/object-record/record-picker/single-record-picker/hooks/useSingleRecordPickerRecords',
  () => ({
    useSingleRecordPickerRecords: () => ({
      pickableMorphItems: [
        {
          recordId: 'ali',
          objectMetadataId: 'person',
          isSelected: false,
          isMatchingSearchFilter: true,
        },
      ],
      loading: false,
    }),
  }),
);
jest.mock(
  '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailMorphRelationSectionDropdown',
  () => ({ RecordDetailMorphRelationSectionDropdown: () => null }),
);
jest.mock(
  '@/object-record/record-field-list/record-detail-section/relation/components/RecordDetailRelationSectionDropdownToMany',
  () => ({ RecordDetailRelationSectionDropdownToMany: () => null }),
);

const sellerField = {
  fieldMetadataId: 'seller',
  type: FieldMetadataType.RELATION,
  label: 'Seller',
  iconName: 'IconUser',
  metadata: {
    fieldName: 'sellFirstLead',
    objectMetadataNameSingular: 'person',
    relationType: RelationType.MANY_TO_ONE,
    relationFieldMetadataId: 'buyers',
    relationObjectMetadataId: 'person',
    relationObjectMetadataNameSingular: 'person',
    relationObjectMetadataNamePlural: 'people',
  },
};

const renderSellerPickers = () => {
  persistField.mockClear();
  const user = userEvent.setup();
  const store = createStore();

  store.set(recordStoreFamilyState.atomFamily('first'), {
    __typename: 'Person',
    id: 'first',
    sellFirstLead: { id: 'old-seller' },
  });
  store.set(searchRecordStoreFamilyState.atomFamily('ali'), {
    recordId: 'ali',
    label: 'Ali',
    objectNameSingular: 'person',
    objectLabelSingular: 'Person',
    tsRank: 1,
    tsRankCD: 1,
  });

  render(
    <Provider store={store}>
      <ThemeProvider colorScheme="light">
        <I18nProvider i18n={i18n}>
          <RecordFieldsScopeContextProvider value={{ scopeInstanceId: 'card' }}>
            {['first', 'second'].map((recordId) => (
              <FieldWidgetRelationEditAction
                key={recordId}
                recordId={recordId}
                fieldDefinition={sellerField}
              />
            ))}
          </RecordFieldsScopeContextProvider>
          <button type="button">Next</button>
        </I18nProvider>
      </ThemeProvider>
    </Provider>,
  );

  return user;
};

describe('seller picker', () => {
  it('returns focus to the opening button on Escape and reopens with a clean search', async () => {
    const user = renderSellerPickers();
    const opener = screen.getByText('Choose seller').closest('button');

    await user.tab();
    await user.tab();
    expect(opener).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.keyboard('Ali{Escape}');

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(persistField).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(screen.getByRole('textbox')).toHaveValue('');
    await user.keyboard('{Escape}');
    await user.tab();
    expect(screen.getByText('Next')).toHaveFocus();
  });

  it('returns focus after changing the seller and saves the selected person once', async () => {
    const user = renderSellerPickers();
    const opener = screen.getByText('Change seller').closest('button');

    await user.click(screen.getByText('Change seller'));
    await user.click(screen.getByText('Ali'));

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(persistField).toHaveBeenCalledTimes(1);
    expect(persistField).toHaveBeenCalledWith({
      recordId: 'first',
      fieldDefinition: sellerField,
      valueToPersist: { id: 'ali' },
    });
    expect(opener).toHaveFocus();
  });

  it('leaves focus on the control clicked outside the picker', async () => {
    const user = renderSellerPickers();
    const next = screen.getByText('Next');

    await user.click(screen.getByText('Change seller'));
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.click(next);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(next).toHaveFocus();
  });
});
