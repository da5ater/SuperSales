import { type CurrentWorkspace } from '@/auth/states/currentWorkspaceState';
import { type PageLayout } from '@/page-layout/types/PageLayout';
import { type PageLayoutTab } from '@/page-layout/types/PageLayoutTab';
import { STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS } from 'twenty-shared/metadata';
import { isDefined } from 'twenty-shared/utils';
import { PageLayoutType, WidgetType } from '~/generated-metadata/graphql';

const ALAMEEN_APPLICATION_UNIVERSAL_IDENTIFIER =
  '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

type GetAlameenRecordTabPresentationParams = {
  pageLayout: Pick<PageLayout, 'type'> &
    Partial<Pick<PageLayout, 'universalIdentifier'>>;
  installedApplications?: CurrentWorkspace['installedApplications'];
  tabs: PageLayoutTab[];
  isEditMode: boolean;
  defaultPinnedTab?: PageLayoutTab;
};

export const getAlameenRecordTabPresentation = ({
  pageLayout,
  installedApplications,
  tabs,
  isEditMode,
  defaultPinnedTab,
}: GetAlameenRecordTabPresentationParams) => {
  const { personRecordPage, companyRecordPage } =
    STANDARD_PAGE_LAYOUT_UNIVERSAL_IDENTIFIERS;
  const isPerson =
    pageLayout.universalIdentifier === personRecordPage.universalIdentifier;

  if (
    isEditMode ||
    pageLayout.type !== PageLayoutType.RECORD_PAGE ||
    (!isPerson &&
      pageLayout.universalIdentifier !== companyRecordPage.universalIdentifier)
  ) {
    return;
  }

  const application = installedApplications?.find(
    ({ universalIdentifier }) =>
      universalIdentifier === ALAMEEN_APPLICATION_UNIVERSAL_IDENTIFIER,
  );

  if (!isDefined(application)) {
    return;
  }

  const primaryTabs = tabs.filter(
    (tab) => tab.applicationId === application.id,
  );

  if (primaryTabs.length === 0) {
    return;
  }

  const secondaryTabs = tabs.filter(
    (tab) => tab.applicationId !== application.id,
  );
  const pinnedLeftTab =
    isPerson &&
    defaultPinnedTab?.widgets.some(
      (widget) => widget.type === WidgetType.FIELDS,
    )
      ? secondaryTabs.find((tab) => tab.id === defaultPinnedTab.id)
      : undefined;

  return {
    tabs: [
      ...primaryTabs,
      ...secondaryTabs.filter((tab) => tab.id !== pinnedLeftTab?.id),
    ],
    primaryCount: primaryTabs.length,
    pinnedLeftTab,
  };
};
