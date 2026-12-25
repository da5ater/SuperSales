import { setupI18n } from '@lingui/core';

import { resolveFieldMetadataOptions } from 'src/engine/metadata-modules/field-metadata/utils/resolve-field-metadata-options.util';
import { resolveFieldMetadataStandardOverride } from 'src/engine/metadata-modules/field-metadata/utils/resolve-field-metadata-standard-override.util';
import { resolveObjectMetadataStandardOverride } from 'src/engine/metadata-modules/object-metadata/utils/resolve-object-metadata-standard-override.util';
import { resolvePageLayoutTabTitle } from 'src/engine/metadata-modules/page-layout-tab/utils/resolve-page-layout-tab-title.util';
import { resolvePageLayoutWidgetTitle } from 'src/engine/metadata-modules/page-layout-widget/utils/resolve-page-layout-widget-title.util';
import { resolveViewFieldGroupName } from 'src/engine/metadata-modules/view-field-group/utils/resolve-view-field-group-name.util';

const listing = {
  universalIdentifier: '240e4f15-21f6-5cee-a072-843eada3b67a',
  isCustom: true,
  labelSingular: 'عرض',
  labelPlural: 'العروض',
  description: 'عرضنا على عقار',
};

const status = {
  universalIdentifier: 'c0c68030-7103-524c-9d59-9ec043a71873',
  isCustom: true,
  label: 'الحالة',
};

const english = setupI18n({ locale: 'en', messages: { en: {} } });
const arabic = setupI18n({ locale: 'ar-SA', messages: { 'ar-SA': {} } });

describe('Alameen metadata displayed in the request locale', () => {
  it('reads the same installed object in both languages', () => {
    expect(
      resolveObjectMetadataStandardOverride(
        listing,
        'labelPlural',
        'en',
        english,
      ),
    ).toBe('Listings');
    expect(
      resolveObjectMetadataStandardOverride(
        listing,
        'description',
        'en',
        english,
      ),
    ).toBe('Our offer on a property');
    expect(
      resolveObjectMetadataStandardOverride(
        listing,
        'labelPlural',
        'ar-SA',
        arabic,
      ),
    ).toBe('العروض');
  });

  it('translates standard overrides installed by the app and preserves renames', () => {
    const company = {
      universalIdentifier: '20202020-b374-4779-a561-80086cb2e17f',
      isCustom: false,
      labelSingular: 'Company',
      labelPlural: 'Companies',
      standardOverrides: { labelPlural: 'المكاتب' },
    };

    expect(
      resolveObjectMetadataStandardOverride(
        company,
        'labelPlural',
        'en',
        english,
      ),
    ).toBe('Offices');
    expect(
      resolveObjectMetadataStandardOverride(
        company,
        'labelPlural',
        'ar-SA',
        arabic,
      ),
    ).toBe('المكاتب');
    expect(
      resolveObjectMetadataStandardOverride(
        { ...company, standardOverrides: { labelPlural: 'مكاتبنا' } },
        'labelPlural',
        'en',
        english,
      ),
    ).toBe('مكاتبنا');
  });

  it('uses explicit translations before catalog entries for custom text', () => {
    expect(
      resolveObjectMetadataStandardOverride(
        {
          ...listing,
          standardOverrides: {
            translations: { en: { labelPlural: 'Offers' } },
          },
        },
        'labelPlural',
        'en',
        english,
      ),
    ).toBe('Offers');
    expect(
      resolveFieldMetadataStandardOverride(
        {
          ...status,
          standardOverrides: { translations: { en: { label: 'Stage' } } },
        },
        'label',
        'en',
        english,
      ),
    ).toBe('Stage');
  });

  it('requires the original identifier and exact label', () => {
    expect(
      resolveFieldMetadataStandardOverride(status, 'label', 'en', english),
    ).toBe('Status');
    expect(
      resolveFieldMetadataStandardOverride(
        { ...status, universalIdentifier: 'another-field' },
        'label',
        'en',
        english,
      ),
    ).toBe('الحالة');
    expect(
      resolveFieldMetadataStandardOverride(
        { ...status, label: 'الحالة الجديدة' },
        'label',
        'en',
        english,
      ),
    ).toBe('الحالة الجديدة');
  });

  it('changes only option labels and leaves the cached options in Arabic', () => {
    const option = {
      id: '80965e59-9c22-5de7-8f26-2309efd8ba4b',
      label: 'متاح',
      value: 'AVAILABLE',
      color: 'green' as const,
      position: 0,
    };
    const field = { ...status, options: [option] };

    expect(resolveFieldMetadataOptions(field, 'en')).toEqual([
      { ...option, label: 'Available' },
    ]);
    expect(resolveFieldMetadataOptions(field, 'ar-SA')?.[0].label).toBe('متاح');
  });

  it('localizes record page sections unless the workspace supplied a title', () => {
    const app = {
      applicationId: 'alameen',
      twentyStandardApplicationId: 'twenty',
      i18nInstance: english,
    };
    const tab = {
      ...app,
      universalIdentifier: '3603d290-e613-5395-bc55-8d5bb114f313',
      title: 'الرئيسية',
    };

    expect(resolvePageLayoutTabTitle(tab)).toBe('Overview');
    expect(
      resolvePageLayoutTabTitle({ ...tab, overrides: { title: tab.title } }),
    ).toBe('الرئيسية');
    expect(
      resolvePageLayoutWidgetTitle({
        ...app,
        universalIdentifier: '51dec968-6ecb-594a-b457-246a6ddc1331',
        title: 'البيانات',
      }),
    ).toBe('Details');
    expect(
      resolveViewFieldGroupName({
        ...app,
        universalIdentifier: '81da5b48-0465-5af6-866e-45f27eccdc5c',
        name: 'التجربة',
      }),
    ).toBe('Experiment');
  });
});
