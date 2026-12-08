import { type createApi } from 'src/jobs/api';
import { type SnapshotObject, type Write } from 'src/make-it-ours/plan';

type Api = ReturnType<typeof createApi>;

// Every object of the workspace with its fields, active or not. Labels come back resolved: an override
// set before reads as the override.
export const readObjects = async (api: Api): Promise<SnapshotObject[]> => {
  const data = await api.metadata<{
    objects: { edges: { node: Omit<SnapshotObject, 'fields'> & { fieldsList: SnapshotObject['fields'] } }[] };
  }>(
    `{ objects(paging: { first: 1000 }, filter: {}) { edges { node {
        id universalIdentifier isActive labelSingular labelPlural icon
        fieldsList { id universalIdentifier isActive label } } } } }`,
  );
  return data.objects.edges.map(({ node: { fieldsList, ...object } }) => ({ ...object, fields: fieldsList }));
};

// One write at a time, in plan order: each is a schema change Twenty migrates before answering.
export const applyWrite = async (api: Api, write: Write): Promise<void> => {
  if (write.kind === 'object') {
    await api.metadata(`mutation($input: UpdateOneObjectInput!) { updateOneObject(input: $input) { id } }`, {
      input: { id: write.id, update: write.update },
    });
    return;
  }
  await api.metadata(`mutation($input: UpdateOneFieldMetadataInput!) { updateOneField(input: $input) { id } }`, {
    input: { id: write.id, update: write.update },
  });
};
