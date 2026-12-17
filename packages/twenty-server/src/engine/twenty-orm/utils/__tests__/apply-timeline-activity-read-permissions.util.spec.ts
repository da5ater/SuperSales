import { type ObjectsPermissions } from 'twenty-shared/types';
import { type ObjectLiteral } from 'typeorm';

import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type FlatRowLevelPermissionPredicate } from 'src/engine/metadata-modules/row-level-permission-predicate/types/flat-row-level-permission-predicate.type';
import {
  ADMIN_ROLE_PERMISSIONS,
  buildRowLevelPermissionContext,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
  ROW_LEVEL_PREDICATES,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import {
  applyTimelineActivityReadPermissions,
  createTimelineActivityReadPermissionQueries,
  type TimelineActivityReadPermissionQueries,
} from 'src/engine/twenty-orm/utils/apply-timeline-activity-read-permissions.util';

// A history row's properties.diff holds the before/after values of another
// record. A role sees that diff only when its row-level rules let it see
// the diffed record, whatever columns it selected: whose record the diff
// belongs to is read from the stored row, not from the caller's selection.

const listingDiff = {
  name: { before: 'Old', after: 'New' },
  bottomPrice: {
    before: { amountMicros: 1, currencyCode: 'EGP' },
    after: { amountMicros: 2, currencyCode: 'EGP' },
  },
  secretOwnerId: { before: null, after: 'member-1' },
  ownerId: { before: null, after: 'member-2' },
};

const listingDiffWithoutHiddenFields = {
  name: listingDiff.name,
  ownerId: listingDiff.ownerId,
};

const noteDiff = { title: { before: 'Old note', after: 'New note' } };

// The history rows as stored. The role's row-level rules let it see
// listing-mine and note-mine only.
const STORED_TIMELINE_ACTIVITIES: Record<string, Record<string, unknown>> = {
  'activity-visible-listing': {
    id: 'activity-visible-listing',
    name: 'listing.updated',
    targetListingId: 'listing-mine',
    targetMemberId: null,
    linkedObjectMetadataId: null,
    linkedRecordId: null,
  },
  'activity-hidden-listing': {
    id: 'activity-hidden-listing',
    name: 'listing.updated',
    targetListingId: 'listing-other',
    targetMemberId: null,
    linkedObjectMetadataId: null,
    linkedRecordId: null,
  },
  'activity-listing-without-target': {
    id: 'activity-listing-without-target',
    name: 'listing.updated',
    targetListingId: null,
    targetMemberId: null,
    linkedObjectMetadataId: null,
    linkedRecordId: null,
  },
  // Both linked notes sit on the visible listing: what decides is the note.
  'activity-visible-note': {
    id: 'activity-visible-note',
    name: 'linked-note.updated',
    targetListingId: 'listing-mine',
    targetMemberId: null,
    linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.note.id,
    linkedRecordId: 'note-mine',
  },
  'activity-hidden-note': {
    id: 'activity-hidden-note',
    name: 'linked-note.updated',
    targetListingId: 'listing-mine',
    targetMemberId: null,
    linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.note.id,
    linkedRecordId: 'note-other',
  },
  'activity-unreadable-object': {
    id: 'activity-unreadable-object',
    name: 'hiddenObject.updated',
    targetListingId: null,
    targetMemberId: null,
    linkedObjectMetadataId: null,
    linkedRecordId: null,
  },
};

const RECORDS_VISIBLE_TO_ROLE: Record<string, string[]> = {
  [HIDDEN_FIELD_OBJECTS.listing.id]: ['listing-mine'],
  [HIDDEN_FIELD_OBJECTS.note.id]: ['note-mine'],
};

const createFakeDatabase = () => {
  const findReadableRecordIdsCalls: [string, string[]][] = [];

  const queries: TimelineActivityReadPermissionQueries = {
    findTimelineActivityDiffSources: jest.fn(
      async (timelineActivityIds: string[]) =>
        timelineActivityIds
          .map((id) => STORED_TIMELINE_ACTIVITIES[id])
          .filter((row) => row !== undefined),
    ),
    findReadableRecordIds: jest.fn(
      async (objectMetadata: FlatObjectMetadata, recordIds: string[]) => {
        findReadableRecordIdsCalls.push([objectMetadata.id, recordIds]);

        return recordIds.filter((recordId) =>
          (RECORDS_VISIBLE_TO_ROLE[objectMetadata.id] ?? []).includes(recordId),
        );
      },
    ),
  };

  return { queries, findReadableRecordIdsCalls };
};

const applyReadPermissions = async <TResult>({
  result,
  objectsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  predicates = [ROW_LEVEL_PREDICATES.listingNameContainsMine],
  shouldBypassPermissionChecks = false,
  objectMetadata = HIDDEN_FIELD_OBJECTS.timelineActivity,
}: {
  result: TResult;
  objectsPermissions?: ObjectsPermissions;
  predicates?: FlatRowLevelPermissionPredicate[];
  shouldBypassPermissionChecks?: boolean;
  objectMetadata?: FlatObjectMetadata;
}) => {
  const database = createFakeDatabase();

  const queryBuilder = {
    ...buildRowLevelPermissionContext(predicates),
    objectRecordsPermissions: objectsPermissions,
    shouldBypassPermissionChecks,
  } as unknown as WorkspaceSelectQueryBuilder<ObjectLiteral>;

  const permittedResult = await applyTimelineActivityReadPermissions({
    result,
    objectMetadata,
    queryBuilder,
    queries: database.queries,
  });

  return { permittedResult, ...database };
};

// What a caller that selected only id and properties gets back.
const selectedRow = (id: string, diff: object) => ({
  id,
  properties: { diff, source: 'manual' },
});

const withoutDiff = (id: string) => ({
  id,
  properties: { source: 'manual' },
});

describe('applyTimelineActivityReadPermissions', () => {
  it('should drop the diff of a listing the role cannot see and keep it for one it can', async () => {
    const { permittedResult } = await applyReadPermissions({
      result: [
        selectedRow('activity-visible-listing', listingDiff),
        selectedRow('activity-hidden-listing', listingDiff),
      ],
    });

    expect(permittedResult).toEqual([
      selectedRow('activity-visible-listing', listingDiffWithoutHiddenFields),
      withoutDiff('activity-hidden-listing'),
    ]);
  });

  it('should give a role without row-level rules the whole diff without name selected', async () => {
    const { permittedResult, findReadableRecordIdsCalls } =
      await applyReadPermissions({
        objectsPermissions: ADMIN_ROLE_PERMISSIONS,
        predicates: [],
        result: [
          selectedRow('activity-visible-listing', listingDiff),
          selectedRow('activity-hidden-listing', listingDiff),
        ],
      });

    expect(permittedResult).toEqual([
      selectedRow('activity-visible-listing', listingDiff),
      selectedRow('activity-hidden-listing', listingDiff),
    ]);
    expect(findReadableRecordIdsCalls).toEqual([]);
  });

  it('should judge linked note rows by the linked note, not the row target', async () => {
    const { permittedResult, findReadableRecordIdsCalls } =
      await applyReadPermissions({
        predicates: [ROW_LEVEL_PREDICATES.noteTitleContainsMine],
        result: [
          selectedRow('activity-visible-note', noteDiff),
          selectedRow('activity-hidden-note', noteDiff),
        ],
      });

    expect(permittedResult).toEqual([
      selectedRow('activity-visible-note', noteDiff),
      withoutDiff('activity-hidden-note'),
    ]);
    expect(findReadableRecordIdsCalls).toEqual([
      [HIDDEN_FIELD_OBJECTS.note.id, ['note-mine', 'note-other']],
    ]);
  });

  it('should run one check per object with row-level rules and none for the others', async () => {
    const { permittedResult, findReadableRecordIdsCalls } =
      await applyReadPermissions({
        predicates: [ROW_LEVEL_PREDICATES.listingNameContainsMine],
        result: [
          selectedRow('activity-visible-listing', listingDiff),
          selectedRow('activity-hidden-listing', listingDiff),
          selectedRow('activity-visible-note', noteDiff),
          selectedRow('activity-hidden-note', noteDiff),
        ],
      });

    expect(findReadableRecordIdsCalls).toEqual([
      [HIDDEN_FIELD_OBJECTS.listing.id, ['listing-mine', 'listing-other']],
    ]);
    // Notes have no rules for this role, so both note diffs stay.
    expect(permittedResult).toEqual([
      selectedRow('activity-visible-listing', listingDiffWithoutHiddenFields),
      withoutDiff('activity-hidden-listing'),
      selectedRow('activity-visible-note', noteDiff),
      selectedRow('activity-hidden-note', noteDiff),
    ]);
  });

  it('should apply to a single record', async () => {
    const { permittedResult } = await applyReadPermissions({
      result: selectedRow('activity-hidden-listing', listingDiff),
    });

    expect(permittedResult).toEqual(withoutDiff('activity-hidden-listing'));
  });

  it('should drop the diff when the row has no diffed record', async () => {
    const { permittedResult } = await applyReadPermissions({
      result: [selectedRow('activity-listing-without-target', listingDiff)],
    });

    expect(permittedResult).toEqual([
      withoutDiff('activity-listing-without-target'),
    ]);
  });

  it('should drop the diff of an object the role cannot read without checking its records', async () => {
    const { permittedResult, findReadableRecordIdsCalls } =
      await applyReadPermissions({
        result: [selectedRow('activity-unreadable-object', { name: {} })],
      });

    expect(permittedResult).toEqual([
      withoutDiff('activity-unreadable-object'),
    ]);
    expect(findReadableRecordIdsCalls).toEqual([]);
  });

  it('should drop the diff, even for an admin, when the stored row is not found', async () => {
    const { permittedResult } = await applyReadPermissions({
      objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      predicates: [],
      result: [selectedRow('activity-missing', listingDiff)],
    });

    expect(permittedResult).toEqual([withoutDiff('activity-missing')]);
  });

  it('should trust the stored row over the selected name', async () => {
    const { permittedResult } = await applyReadPermissions({
      result: [
        {
          ...selectedRow('activity-hidden-listing', listingDiff),
          name: 'note.updated',
        },
      ],
    });

    expect(permittedResult).toEqual([
      { ...withoutDiff('activity-hidden-listing'), name: 'note.updated' },
    ]);
  });

  describe('when id is not selected', () => {
    const rowWithoutId = (name: string | undefined) => ({
      ...(name !== undefined && { name }),
      properties: { diff: listingDiff },
    });

    it('should drop the diff of an object with row-level rules for the role', async () => {
      const { permittedResult, queries } = await applyReadPermissions({
        result: [rowWithoutId('listing.updated')],
      });

      expect(permittedResult).toEqual([
        { name: 'listing.updated', properties: {} },
      ]);
      expect(queries.findTimelineActivityDiffSources).not.toHaveBeenCalled();
    });

    it('should keep the selected name rule for a role without row-level rules', async () => {
      const { permittedResult } = await applyReadPermissions({
        objectsPermissions: ADMIN_ROLE_PERMISSIONS,
        predicates: [],
        result: [rowWithoutId('listing.updated')],
      });

      expect(permittedResult).toEqual([rowWithoutId('listing.updated')]);
    });

    it('should drop the diff when name is not selected either', async () => {
      const { permittedResult } = await applyReadPermissions({
        objectsPermissions: ADMIN_ROLE_PERMISSIONS,
        predicates: [],
        result: [rowWithoutId(undefined)],
      });

      expect(permittedResult).toEqual([{ properties: {} }]);
    });
  });

  it('should run no query when no returned row has a diff', async () => {
    const result = [withoutDiff('activity-hidden-listing'), { id: 'x' }];

    const { permittedResult, queries } = await applyReadPermissions({
      result,
    });

    expect(permittedResult).toBe(result);
    expect(queries.findTimelineActivityDiffSources).not.toHaveBeenCalled();
    expect(queries.findReadableRecordIds).not.toHaveBeenCalled();
  });

  it('should leave the result untouched when permission checks are bypassed', async () => {
    const result = [selectedRow('activity-hidden-listing', listingDiff)];

    const { permittedResult, queries } = await applyReadPermissions({
      result,
      shouldBypassPermissionChecks: true,
    });

    expect(permittedResult).toBe(result);
    expect(queries.findTimelineActivityDiffSources).not.toHaveBeenCalled();
  });

  it('should leave other objects untouched', async () => {
    const result = [{ id: 'listing-other', properties: { diff: listingDiff } }];

    const { permittedResult } = await applyReadPermissions({
      result,
      objectMetadata: HIDDEN_FIELD_OBJECTS.listing,
    });

    expect(permittedResult).toBe(result);
  });
});

describe('createTimelineActivityReadPermissionQueries', () => {
  const createRecordingSelectQueryBuilder = (rows: object[]) => {
    const createdQueryBuilders: {
      objectNameSingular: string;
      shouldBypassPermissionChecks: boolean;
      selections: [string, string][];
      wheres: [string, ObjectLiteral][];
      withDeleted: boolean;
    }[] = [];

    const createSelectQueryBuilder = ({
      objectNameSingular,
      shouldBypassPermissionChecks,
    }: {
      objectNameSingular: string;
      shouldBypassPermissionChecks: boolean;
    }) => {
      const recorded = {
        objectNameSingular,
        shouldBypassPermissionChecks,
        selections: [] as [string, string][],
        wheres: [] as [string, ObjectLiteral][],
        withDeleted: false,
      };

      createdQueryBuilders.push(recorded);

      const queryBuilder = {
        select: (selection: string, alias: string) => {
          recorded.selections = [[selection, alias]];

          return queryBuilder;
        },
        addSelect: (selection: string, alias: string) => {
          recorded.selections.push([selection, alias]);

          return queryBuilder;
        },
        where: (condition: string, params: ObjectLiteral) => {
          recorded.wheres.push([condition, params]);

          return queryBuilder;
        },
        withDeleted: () => {
          recorded.withDeleted = true;

          return queryBuilder;
        },
        getRawMany: async () => rows,
      };

      return queryBuilder as unknown as WorkspaceSelectQueryBuilder<ObjectLiteral>;
    };

    return { createSelectQueryBuilder, createdQueryBuilders };
  };

  it('should read the stored history rows, deleted ones included, bypassing permissions', async () => {
    const storedRow = STORED_TIMELINE_ACTIVITIES['activity-visible-listing'];
    const { createSelectQueryBuilder, createdQueryBuilders } =
      createRecordingSelectQueryBuilder([storedRow]);

    const rows = await createTimelineActivityReadPermissionQueries({
      timelineActivityObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
      flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
      createSelectQueryBuilder,
    }).findTimelineActivityDiffSources(['activity-visible-listing']);

    expect(rows).toEqual([storedRow]);
    expect(createdQueryBuilders).toEqual([
      {
        objectNameSingular: 'timelineActivity',
        shouldBypassPermissionChecks: true,
        selections: [
          ['"timelineActivity"."id"', 'id'],
          ['"timelineActivity"."name"', 'name'],
          [
            '"timelineActivity"."linkedObjectMetadataId"',
            'linkedObjectMetadataId',
          ],
          ['"timelineActivity"."linkedRecordId"', 'linkedRecordId'],
          ['"timelineActivity"."targetListingId"', 'targetListingId'],
          ['"timelineActivity"."targetMemberId"', 'targetMemberId'],
        ],
        wheres: [
          [
            '"timelineActivity"."id" IN (:...timelineActivityIds)',
            { timelineActivityIds: ['activity-visible-listing'] },
          ],
        ],
        withDeleted: true,
      },
    ]);
  });

  it("should check the diffed records under the caller's permissions", async () => {
    const { createSelectQueryBuilder, createdQueryBuilders } =
      createRecordingSelectQueryBuilder([{ id: 'listing-mine' }]);

    const readableRecordIds = await createTimelineActivityReadPermissionQueries(
      {
        timelineActivityObjectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
        createSelectQueryBuilder,
      },
    ).findReadableRecordIds(HIDDEN_FIELD_OBJECTS.listing, [
      'listing-mine',
      'listing-other',
    ]);

    expect(readableRecordIds).toEqual(['listing-mine']);
    expect(createdQueryBuilders).toEqual([
      {
        objectNameSingular: 'listing',
        shouldBypassPermissionChecks: false,
        selections: [['"listing"."id"', 'id']],
        wheres: [
          [
            '"listing"."id" IN (:...recordIds)',
            { recordIds: ['listing-mine', 'listing-other'] },
          ],
        ],
        withDeleted: true,
      },
    ]);
  });
});
