import { interpolateCommandMenuItemFields } from '@/command-menu-item/display/utils/interpolateCommandMenuItemFields';
import { i18n } from '@lingui/core';
import { type CommandMenuContextApi } from 'twenty-shared/types';
import {
  type CommandMenuItemFieldsFragment,
  EngineComponentKey,
} from '~/generated-metadata/graphql';
import { messages as arabic } from '~/locales/generated/ar-SA';
import { messages as english } from '~/locales/generated/en';

const create = {
  engineComponentKey: EngineComponentKey.CREATE_NEW_RECORD,
  icon: 'IconPlus',
  label: 'Create new ${capitalize(objectMetadataItem.labelSingular)}',
  shortLabel: 'New ${capitalize(objectMetadataItem.labelSingular)}',
} as CommandMenuItemFieldsFragment;

const context = (labelSingular?: string) =>
  ({
    objectMetadataItem: { labelSingular },
  }) as unknown as CommandMenuContextApi;

beforeEach(() => {
  i18n.load('ar-SA', arabic);
  i18n.activate('ar-SA');
});

afterEach(() => {
  i18n.load('en', english);
  i18n.activate('en');
});

it('uses the catalog for the standard Create button and menu entry', () => {
  expect(interpolateCommandMenuItemFields(create, context('منطقة'))).toEqual({
    iconKey: 'IconPlus',
    label: 'إضافة منطقة',
    shortLabel: 'إضافة منطقة',
  });
});

it('preserves custom templates and a disabled short label', () => {
  expect(
    interpolateCommandMenuItemFields(
      {
        ...create,
        label: 'Add ${objectMetadataItem.labelSingular}',
        shortLabel: null,
      },
      context('منطقة'),
    ),
  ).toMatchObject({ label: 'Add منطقة', shortLabel: null });
  expect(
    interpolateCommandMenuItemFields(
      { ...create, shortLabel: 'Custom' },
      context('منطقة'),
    ),
  ).toMatchObject({ label: 'إضافة منطقة', shortLabel: 'Custom' });
});

it('preserves fallback interpolation and English capitalization', () => {
  expect(interpolateCommandMenuItemFields(create, context()).shortLabel).toBe(
    'New ',
  );
  i18n.load('en', english);
  i18n.activate('en');
  expect(
    interpolateCommandMenuItemFields(create, context('area')),
  ).toMatchObject({
    label: 'Create new Area',
    shortLabel: 'New Area',
  });
});
