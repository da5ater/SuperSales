import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import {
  FieldMetadataType,
  type ObjectPermissions,
  type ObjectsPermissions,
  RelationOnDeleteAction,
  RowLevelPermissionPredicateOperand,
} from 'twenty-shared/types';
import { Brackets, type ObjectLiteral } from 'typeorm';

import { RelationType } from 'src/engine/metadata-modules/field-metadata/interfaces/relation-type.interface';
import { type FeatureFlagMap } from 'src/engine/core-modules/feature-flag/interfaces/feature-flag-map.interface';
import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { createEmptyFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/constant/create-empty-flat-entity-maps.constant';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { addFlatEntityToFlatEntityMapsOrThrow } from 'src/engine/metadata-modules/flat-entity/utils/add-flat-entity-to-flat-entity-maps-or-throw.util';
import { getFlatFieldMetadataMock } from 'src/engine/metadata-modules/flat-field-metadata/__mocks__/get-flat-field-metadata.mock';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { getFlatObjectMetadataMock } from 'src/engine/metadata-modules/flat-object-metadata/__mocks__/get-flat-object-metadata.mock';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { buildRowLevelPermissionContext } from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type WorkspaceSelectQueryBuilder } from 'src/engine/twenty-orm/repository/workspace-select-query-builder';
import { applyRowLevelPermissionPredicates } from 'src/engine/twenty-orm/utils/apply-row-level-permission-predicates.util';
import {
  getUnreadableTargetJoinColumnNames,
  isLinkRecordReadable,
} from 'src/engine/twenty-orm/utils/link-record-target-permissions.util';

// A role that reads people, reads listings under a row-level rule, and
// cannot read deals. Attachments, note links and history rows point at all
// three; a plain object (person) points at a deal too.

const PERSON_ID = '55555555-0000-4000-8000-000000000001';
const LISTING_ID = '55555555-0000-4000-8000-000000000002';
const DEAL_ID = '55555555-0000-4000-8000-000000000003';
const ATTACHMENT_ID = '55555555-0000-4000-8000-000000000004';
const NOTE_TARGET_ID = '55555555-0000-4000-8000-000000000005';

const manyToOne = (
  id: string,
  objectMetadataId: string,
  name: string,
  targetObjectMetadataId: string,
): FlatFieldMetadata =>
  getFlatFieldMetadataMock({
    id,
    universalIdentifier: id,
    objectMetadataId,
    name,
    type: FieldMetadataType.RELATION,
    settings: {
      relationType: RelationType.MANY_TO_ONE,
      onDelete: RelationOnDeleteAction.SET_NULL,
      joinColumnName: `${name}Id`,
    },
    relationTargetObjectMetadataId: targetObjectMetadataId,
    relationTargetFieldMetadataId: id,
  });

const FIELDS = [
  getFlatFieldMetadataMock({
    id: '66666666-0000-4000-8000-000000000001',
    universalIdentifier: '66666666-0000-4000-8000-000000000001',
    objectMetadataId: ATTACHMENT_ID,
    name: 'name',
    type: FieldMetadataType.TEXT,
  }),
  manyToOne(
    '66666666-0000-4000-8000-000000000002',
    ATTACHMENT_ID,
    'targetPerson',
    PERSON_ID,
  ),
  manyToOne(
    '66666666-0000-4000-8000-000000000003',
    ATTACHMENT_ID,
    'targetListing',
    LISTING_ID,
  ),
  manyToOne(
    '66666666-0000-4000-8000-000000000004',
    ATTACHMENT_ID,
    'targetDeal',
    DEAL_ID,
  ),
  // Not a target: the person who uploaded it.
  manyToOne(
    '66666666-0000-4000-8000-000000000005',
    ATTACHMENT_ID,
    'uploadedByDeal',
    DEAL_ID,
  ),
  manyToOne(
    '66666666-0000-4000-8000-000000000006',
    NOTE_TARGET_ID,
    'targetDeal',
    DEAL_ID,
  ),
  manyToOne(
    '66666666-0000-4000-8000-000000000007',
    PERSON_ID,
    'targetDeal',
    DEAL_ID,
  ),
];

const object = (
  id: string,
  nameSingular: string,
  universalIdentifier: string = id,
): FlatObjectMetadata =>
  getFlatObjectMetadataMock({
    id,
    nameSingular,
    namePlural: `${nameSingular}s`,
    universalIdentifier,
    fieldIds: FIELDS.filter((field) => field.objectMetadataId === id).map(
      (field) => field.id,
    ),
  });

const OBJECTS = {
  person: object(PERSON_ID, 'person'),
  listing: object(LISTING_ID, 'listing'),
  deal: object(DEAL_ID, 'deal'),
  attachment: object(
    ATTACHMENT_ID,
    'attachment',
    STANDARD_OBJECTS.attachment.universalIdentifier,
  ),
  noteTarget: object(
    NOTE_TARGET_ID,
    'noteTarget',
    STANDARD_OBJECTS.noteTarget.universalIdentifier,
  ),
};

const mapsOf = <T extends FlatFieldMetadata | FlatObjectMetadata>(
  entities: T[],
): FlatEntityMaps<T> =>
  entities.reduce(
    (flatEntityMaps, flatEntity) =>
      addFlatEntityToFlatEntityMapsOrThrow({ flatEntity, flatEntityMaps }),
    createEmptyFlatEntityMaps() as FlatEntityMaps<T>,
  );

const internalContext = {
  flatFieldMetadataMaps: mapsOf(FIELDS),
  flatObjectMetadataMaps: mapsOf(Object.values(OBJECTS)),
};

const permissions = (
  overrides: Partial<ObjectPermissions> = {},
): ObjectPermissions => ({
  canReadObjectRecords: true,
  canUpdateObjectRecords: true,
  canSoftDeleteObjectRecords: true,
  canDestroyObjectRecords: true,
  restrictedFields: {},
  rowLevelPermissionPredicates: [],
  rowLevelPermissionPredicateGroups: [],
  ...overrides,
});

const RESTRICTED: ObjectsPermissions = {
  [PERSON_ID]: permissions(),
  [LISTING_ID]: permissions({
    rowLevelPermissionPredicates: [
      {
        id: 'predicate',
        fieldMetadataId: 'listing-name',
        objectMetadataId: LISTING_ID,
        operand: RowLevelPermissionPredicateOperand.CONTAINS,
        value: 'mine',
      } as unknown as ObjectPermissions['rowLevelPermissionPredicates'][number],
    ],
  }),
  [DEAL_ID]: permissions({ canReadObjectRecords: false }),
  [ATTACHMENT_ID]: permissions(),
  [NOTE_TARGET_ID]: permissions(),
};

const ADMIN: ObjectsPermissions = Object.fromEntries(
  Object.values(OBJECTS).map((flatObject) => [flatObject.id, permissions()]),
);

describe('getUnreadableTargetJoinColumnNames', () => {
  it('should list the targets of an unreadable object or one with row-level rules', () => {
    expect(
      getUnreadableTargetJoinColumnNames({
        objectMetadata: OBJECTS.attachment,
        objectsPermissions: RESTRICTED,
        internalContext,
      }).sort(),
    ).toEqual(['targetDealId', 'targetListingId']);
  });

  it('should list nothing for a role that reads every target in full', () => {
    expect(
      getUnreadableTargetJoinColumnNames({
        objectMetadata: OBJECTS.attachment,
        objectsPermissions: ADMIN,
        internalContext,
      }),
    ).toEqual([]);
  });

  it('should treat a target with no permission entry as unreadable', () => {
    expect(
      getUnreadableTargetJoinColumnNames({
        objectMetadata: OBJECTS.noteTarget,
        objectsPermissions: {},
        internalContext,
      }),
    ).toEqual(['targetDealId']);
  });

  it('should leave objects other than the link objects alone', () => {
    expect(
      getUnreadableTargetJoinColumnNames({
        objectMetadata: OBJECTS.person,
        objectsPermissions: RESTRICTED,
        internalContext,
      }),
    ).toEqual([]);
  });
});

describe('isLinkRecordReadable', () => {
  const readable = (record: ObjectLiteral | undefined) =>
    isLinkRecordReadable({
      record,
      objectMetadata: OBJECTS.attachment,
      objectsPermissions: RESTRICTED,
      internalContext,
    });

  it('should hide a file on a deal and keep a file on a person', () => {
    expect(readable({ targetDealId: 'deal-1', targetPersonId: null })).toBe(
      false,
    );
    expect(readable({ targetPersonId: 'person-1', targetDealId: null })).toBe(
      true,
    );
    expect(readable(undefined)).toBe(true);
  });
});

describe('applyRowLevelPermissionPredicates on a link object', () => {
  const run = ({
    objectsPermissions,
    queryType,
    shouldBypassPermissionChecks = false,
  }: {
    objectsPermissions: ObjectsPermissions;
    queryType: 'select' | 'update' | 'soft-delete' | 'delete';
    shouldBypassPermissionChecks?: boolean;
  }) => {
    const { internalContext: rowLevelContext, authContext } =
      buildRowLevelPermissionContext([]);
    const where = jest.fn();
    const andWhere = jest.fn();

    applyRowLevelPermissionPredicates({
      queryBuilder: {
        where,
        andWhere,
        objectRecordsPermissions: objectsPermissions,
        shouldBypassPermissionChecks,
        expressionMap: { wheres: [{}], queryType },
      } as unknown as WorkspaceSelectQueryBuilder<ObjectLiteral>,
      objectMetadata: OBJECTS.attachment,
      internalContext: {
        ...rowLevelContext,
        ...internalContext,
      } as unknown as WorkspaceInternalContext,
      authContext,
      featureFlagMap: {} as FeatureFlagMap,
    });

    // The condition comes wrapped in brackets: render its inner text.
    const conditionOf = (call: unknown[]) => {
      const inner = jest.fn();

      (call[0] as Brackets).whereFactory({ where: inner } as never);

      return inner.mock.calls[0][0] as string;
    };

    return { where, andWhere, conditionOf };
  };

  it('should AND an IS NULL on each unreadable target into a read', () => {
    const { andWhere, where, conditionOf } = run({
      objectsPermissions: RESTRICTED,
      queryType: 'select',
    });

    expect(where).not.toHaveBeenCalled();
    expect(andWhere).toHaveBeenCalledTimes(1);
    expect(andWhere.mock.calls[0][0]).toBeInstanceOf(Brackets);
    expect(conditionOf(andWhere.mock.calls[0])).toContain(
      '"attachment"."targetDealId" IS NULL',
    );
    expect(conditionOf(andWhere.mock.calls[0])).toContain(
      '"attachment"."targetListingId" IS NULL',
    );
  });

  it('should reference the table directly in a delete', () => {
    const { andWhere, conditionOf } = run({
      objectsPermissions: RESTRICTED,
      queryType: 'delete',
    });

    expect(conditionOf(andWhere.mock.calls[0])).toContain(
      '"targetDealId" IS NULL',
    );
    expect(conditionOf(andWhere.mock.calls[0])).not.toContain('"attachment".');
  });

  it('should add nothing for a role that reads every target', () => {
    const { andWhere, where } = run({
      objectsPermissions: ADMIN,
      queryType: 'select',
    });

    expect(where).not.toHaveBeenCalled();
    expect(andWhere).not.toHaveBeenCalled();
  });
});
