import { DEFAULT_PERSON_RECORD_PAGE_LAYOUT } from '@/page-layout/constants/DefaultPersonRecordPageLayout';
import { getAlameenRecordTabPresentation } from '@/page-layout/utils/getAlameenRecordTabPresentation';
import { getPageLayoutTabListInitialActiveTabId } from '@/page-layout/utils/getPageLayoutTabListInitialActiveTabId';
import { STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS } from 'twenty-shared/metadata';
import { PageLayoutType } from '~/generated-metadata/graphql';

describe('getAlameenRecordTabPresentation', () => {
  const { personRecordPage, companyRecordPage } =
    STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS;
  const [contact, timeline, tasks] = DEFAULT_PERSON_RECORD_PAGE_LAYOUT.tabs;
  const application = {
    id: 'workspace-install',
    name: 'Renamed app',
    universalIdentifier: '723f1765-8d4f-4f03-b568-12cbc34d2d2c',
  };
  const client = {
    ...contact,
    applicationId: application.id,
    id: 'client',
    title: 'العميل',
  };
  const properties = { ...client, id: 'properties', title: 'العقارات' };
  const office = { ...client, id: 'office', title: 'المكتب' };
  const person = {
    pageLayout: {
      type: PageLayoutType.RECORD_PAGE,
      universalIdentifier: personRecordPage.universalIdentifier,
    },
    tabs: [contact, timeline, client, tasks, properties],
    installedApplications: [application],
    isEditMode: false,
    defaultPinnedTab: contact,
  };

  it('keeps the contact panel and groups only the installed app’s tabs first in their original order', () => {
    const other = { ...client, id: 'other', applicationId: 'different-app' };
    expect(
      getAlameenRecordTabPresentation({
        ...person,
        tabs: [...person.tabs, other],
      }),
    ).toEqual({
      tabs: [client, properties, timeline, tasks, other],
      primaryCount: 2,
      pinnedLeftTab: contact,
    });
  });

  it('keeps contact fields available in More when mobile or in a side panel', () => {
    expect(
      getAlameenRecordTabPresentation({
        ...person,
        defaultPinnedTab: undefined,
      }),
    ).toEqual({
      tabs: [client, properties, contact, timeline, tasks],
      primaryCount: 2,
      pinnedLeftTab: undefined,
    });
  });

  it('puts Office in the main area and keeps a selected secondary tab active', () => {
    const presentation = getAlameenRecordTabPresentation({
      ...person,
      pageLayout: {
        ...person.pageLayout,
        universalIdentifier: companyRecordPage.universalIdentifier,
      },
      tabs: [office, timeline, tasks],
      defaultPinnedTab: office,
    });
    expect(presentation).toEqual({
      tabs: [office, timeline, tasks],
      primaryCount: 1,
      pinnedLeftTab: undefined,
    });
    const layout = {
      tabs: presentation?.tabs ?? [],
      isMobile: false,
      isInSidePanel: false,
    };
    expect(
      getPageLayoutTabListInitialActiveTabId({ ...layout, activeTabId: null }),
    ).toBe(office.id);
    expect(
      getPageLayoutTabListInitialActiveTabId({
        ...layout,
        activeTabId: tasks.id,
      }),
    ).toBe(tasks.id);
  });

  it('does not restore filtered tabs or pin an activity instead of contact fields', () => {
    expect(
      getAlameenRecordTabPresentation({
        ...person,
        tabs: [timeline, properties],
        defaultPinnedTab: timeline,
      }),
    ).toEqual({
      tabs: [properties, timeline],
      primaryCount: 1,
      pinnedLeftTab: undefined,
    });
  });

  it.each([
    ['edit mode', { isEditMode: true }],
    ['no installation', { installedApplications: [] }],
    [
      'a different installation',
      {
        installedApplications: [
          { ...application, universalIdentifier: 'different-app' },
        ],
      },
    ],
    ['no visible app tabs', { tabs: [contact, timeline, tasks] }],
    [
      'a custom layout',
      {
        pageLayout: {
          ...person.pageLayout,
          universalIdentifier: 'custom-layout',
        },
      },
    ],
    [
      'a dashboard',
      { pageLayout: { ...person.pageLayout, type: PageLayoutType.DASHBOARD } },
    ],
  ])('leaves native rendering in place for %s', (_scenario, overrides) => {
    expect(
      getAlameenRecordTabPresentation({ ...person, ...overrides }),
    ).toBeUndefined();
  });
});
