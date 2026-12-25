import { type createApi } from 'src/jobs/api';
import { type Snapshot, type SnapshotMenuItem, type SnapshotObject, type SnapshotWidget, type Write } from 'src/make-it-ours/plan';
import { STANDARD } from 'src/make-it-ours/state';

type Api = ReturnType<typeof createApi>;

// Every object of the workspace with its fields, active or not. Labels come back resolved: an override
// set before reads as the override.
const readObjects = async (api: Api): Promise<SnapshotObject[]> => {
  const data = await api.metadata<{
    objects: { edges: { node: Omit<SnapshotObject, 'fields'> & { fieldsList: SnapshotObject['fields'] } }[] };
  }>(
    `{ objects(paging: { first: 1000 }, filter: {}) { edges { node {
        id universalIdentifier applicationId isActive labelSingular labelPlural icon
        fieldsList { id universalIdentifier isActive label } } } } }`,
  );
  return data.objects.edges.map(({ node: { fieldsList, ...object } }) => ({ ...object, fields: fieldsList }));
};

// The cards of the record pages of Company and Person, the objects whose pages we change.
const readRecordPageWidgets = async (api: Api, objectIds: string[]): Promise<SnapshotWidget[]> => {
  type Widget = Omit<SnapshotWidget, 'objectMetadataId' | 'fieldMetadataId'> & { configuration: { fieldMetadataId?: string } | null };
  const pages = await Promise.all(
    objectIds.map(async (objectMetadataId) => ({
      objectMetadataId,
      layouts: (
        await api.metadata<{ getPageLayouts: { tabs: { widgets: Widget[] }[] }[] }>(
          `query($objectMetadataId: String!) { getPageLayouts(objectMetadataId: $objectMetadataId, pageLayoutType: RECORD_PAGE) {
            tabs { widgets { id applicationId type configuration { ... on FieldConfiguration { fieldMetadataId } } } } } }`,
          { objectMetadataId },
        )
      ).getPageLayouts,
    })),
  );
  return pages.flatMap(({ objectMetadataId, layouts }) =>
    layouts.flatMap((layout) =>
      layout.tabs.flatMap((tab) =>
        tab.widgets.map(({ configuration, ...w }) => ({
          ...w,
          objectMetadataId,
          fieldMetadataId: configuration?.fieldMetadataId ?? null,
        })),
      ),
    ),
  );
};

// The workspace's menu. An app token has no member, so it reads only workspace-level items.
const readMenu = async (api: Api): Promise<SnapshotMenuItem[]> =>
  (
    await api.metadata<{ navigationMenuItems: (SnapshotMenuItem & { userWorkspaceId: string | null })[] }>(
      `{ navigationMenuItems { id type applicationId targetObjectMetadataId folderId userWorkspaceId } }`,
    )
  ).navigationMenuItems
    .filter((m) => m.userWorkspaceId === null)
    .map(({ userWorkspaceId: _, ...m }) => m);

const readInstalledObjects = async (api: Api) => {
  try {
    return await readObjects(api);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith('GraphQL metadata 200:') ||
      !error.message.includes('"message":"Could not find flat entity in maps"')) throw error;

    const workspaceCacheExpiryMs = 11_000;
    await new Promise((resolve) => setTimeout(resolve, workspaceCacheExpiryMs));
    return readObjects(api);
  }
};

export const readSnapshot = async (api: Api): Promise<Snapshot> => {
  const objects = await readInstalledObjects(api);
  const idOf = (uid: string) => objects.find((o) => o.universalIdentifier === uid)?.id;
  const company = idOf(STANDARD.company.object);
  const person = idOf(STANDARD.person.object);
  return {
    objects,
    widgets: await readRecordPageWidgets(api, [company, person].filter((id): id is string => !!id)),
    menu: await readMenu(api),
  };
};

// One write at a time, in plan order: each object or field write is a schema change Twenty migrates
// before answering.
export const applyWrite = async (api: Api, write: Write): Promise<void> => {
  switch (write.kind) {
    case 'object':
      await api.metadata(`mutation($input: UpdateOneObjectInput!) { updateOneObject(input: $input) { id } }`, {
        input: { id: write.id, update: write.update },
      });
      return;
    case 'field':
      await api.metadata(`mutation($input: UpdateOneFieldMetadataInput!) { updateOneField(input: $input) { id } }`, {
        input: { id: write.id, update: write.update },
      });
      return;
    case 'removeMenuItem':
      await api.metadata(`mutation($id: UUID!) { deleteNavigationMenuItem(id: $id) { id } }`, { id: write.id });
      return;
    case 'removeCard':
      await api.metadata(`mutation($id: String!) { destroyPageLayoutWidget(id: $id) }`, { id: write.id });
      return;
  }
};
