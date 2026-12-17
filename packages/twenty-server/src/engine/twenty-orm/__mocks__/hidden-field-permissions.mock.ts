import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import {
  FieldMetadataType,
  type ObjectPermissions,
  type ObjectsPermissions,
  RelationOnDeleteAction,
  RowLevelPermissionPredicateOperand,
} from 'twenty-shared/types';

import { RelationType } from 'src/engine/metadata-modules/field-metadata/interfaces/relation-type.interface';
import { type WorkspaceInternalContext } from 'src/engine/twenty-orm/interfaces/workspace-internal-context.interface';

import { type WorkspaceAuthContext } from 'src/engine/core-modules/auth/types/workspace-auth-context.type';

import { createEmptyFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/constant/create-empty-flat-entity-maps.constant';
import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { addFlatEntityToFlatEntityMapsOrThrow } from 'src/engine/metadata-modules/flat-entity/utils/add-flat-entity-to-flat-entity-maps-or-throw.util';
import { getFlatFieldMetadataMock } from 'src/engine/metadata-modules/flat-field-metadata/__mocks__/get-flat-field-metadata.mock';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { getFlatObjectMetadataMock } from 'src/engine/metadata-modules/flat-object-metadata/__mocks__/get-flat-object-metadata.mock';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { type FlatRowLevelPermissionPredicate } from 'src/engine/metadata-modules/row-level-permission-predicate/types/flat-row-level-permission-predicate.type';

// A listing whose bottomPrice and secretOwner are hidden from the role, a
// member whose salary is hidden, a note with nothing hidden, and the
// timelineActivity system object that records their history.

const LISTING_ID = '11111111-0000-4000-8000-000000000001';
const MEMBER_ID = '11111111-0000-4000-8000-000000000002';
const NOTE_ID = '11111111-0000-4000-8000-000000000003';
const TIMELINE_ACTIVITY_ID = '11111111-0000-4000-8000-000000000004';
const HIDDEN_OBJECT_ID = '11111111-0000-4000-8000-000000000005';

const field = (
  overrides: Pick<FlatFieldMetadata, 'id' | 'objectMetadataId' | 'name'> &
    Partial<FlatFieldMetadata>,
): FlatFieldMetadata =>
  getFlatFieldMetadataMock({
    type: FieldMetadataType.TEXT,
    universalIdentifier: overrides.id,
    ...overrides,
  });

const manyToOne = ({
  id,
  objectMetadataId,
  name,
  targetObjectMetadataId,
}: {
  id: string;
  objectMetadataId: string;
  name: string;
  targetObjectMetadataId: string;
}): FlatFieldMetadata =>
  field({
    id,
    objectMetadataId,
    name,
    type: FieldMetadataType.RELATION,
    settings: {
      relationType: RelationType.MANY_TO_ONE,
      onDelete: RelationOnDeleteAction.SET_NULL,
      joinColumnName: `${name}Id`,
    },
    relationTargetObjectMetadataId: targetObjectMetadataId,
    // The inverse field is never read by these tests.
    relationTargetFieldMetadataId: id,
  });

export const HIDDEN_FIELD_FIELDS = {
  listingName: field({
    id: '33333333-0000-4000-8000-000000000001',
    objectMetadataId: LISTING_ID,
    name: 'name',
  }),
  listingBottomPrice: field({
    id: '33333333-0000-4000-8000-000000000002',
    objectMetadataId: LISTING_ID,
    name: 'bottomPrice',
    type: FieldMetadataType.CURRENCY,
  }),
  listingOwner: manyToOne({
    id: '33333333-0000-4000-8000-000000000003',
    objectMetadataId: LISTING_ID,
    name: 'owner',
    targetObjectMetadataId: MEMBER_ID,
  }),
  listingSecretOwner: manyToOne({
    id: '33333333-0000-4000-8000-000000000004',
    objectMetadataId: LISTING_ID,
    name: 'secretOwner',
    targetObjectMetadataId: MEMBER_ID,
  }),
  // A relation into an object the restricted role cannot read at all.
  listingVault: manyToOne({
    id: '33333333-0000-4000-8000-000000000011',
    objectMetadataId: LISTING_ID,
    name: 'vault',
    targetObjectMetadataId: HIDDEN_OBJECT_ID,
  }),
  memberName: field({
    id: '33333333-0000-4000-8000-000000000005',
    objectMetadataId: MEMBER_ID,
    name: 'name',
  }),
  memberSalary: field({
    id: '33333333-0000-4000-8000-000000000006',
    objectMetadataId: MEMBER_ID,
    name: 'salary',
    type: FieldMetadataType.NUMBER,
  }),
  noteTitle: field({
    id: '33333333-0000-4000-8000-000000000007',
    objectMetadataId: NOTE_ID,
    name: 'title',
  }),
  timelineActivityName: field({
    id: '33333333-0000-4000-8000-000000000008',
    objectMetadataId: TIMELINE_ACTIVITY_ID,
    name: 'name',
  }),
  timelineActivityProperties: field({
    id: '33333333-0000-4000-8000-000000000009',
    objectMetadataId: TIMELINE_ACTIVITY_ID,
    name: 'properties',
    type: FieldMetadataType.RAW_JSON,
  }),
  // The history row's links to the record it belongs to.
  timelineActivityTargetListing: manyToOne({
    id: '33333333-0000-4000-8000-000000000012',
    objectMetadataId: TIMELINE_ACTIVITY_ID,
    name: 'targetListing',
    targetObjectMetadataId: LISTING_ID,
  }),
  timelineActivityTargetMember: manyToOne({
    id: '33333333-0000-4000-8000-000000000013',
    objectMetadataId: TIMELINE_ACTIVITY_ID,
    name: 'targetMember',
    targetObjectMetadataId: MEMBER_ID,
  }),
  hiddenObjectName: field({
    id: '33333333-0000-4000-8000-000000000010',
    objectMetadataId: HIDDEN_OBJECT_ID,
    name: 'name',
  }),
};

const fieldIdsOf = (objectMetadataId: string) =>
  Object.values(HIDDEN_FIELD_FIELDS)
    .filter((flatField) => flatField.objectMetadataId === objectMetadataId)
    .map((flatField) => flatField.id);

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
    fieldIds: fieldIdsOf(id),
  });

export const HIDDEN_FIELD_OBJECTS = {
  listing: object(LISTING_ID, 'listing'),
  member: object(MEMBER_ID, 'member'),
  note: object(NOTE_ID, 'note'),
  timelineActivity: object(
    TIMELINE_ACTIVITY_ID,
    'timelineActivity',
    STANDARD_OBJECTS.timelineActivity.universalIdentifier,
  ),
  hiddenObject: object(HIDDEN_OBJECT_ID, 'hiddenObject'),
};

export const HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS: FlatEntityMaps<FlatFieldMetadata> =
  Object.values(HIDDEN_FIELD_FIELDS).reduce(
    (flatEntityMaps, flatEntity) =>
      addFlatEntityToFlatEntityMapsOrThrow({ flatEntity, flatEntityMaps }),
    createEmptyFlatEntityMaps() as FlatEntityMaps<FlatFieldMetadata>,
  );

export const HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS: FlatEntityMaps<FlatObjectMetadata> =
  Object.values(HIDDEN_FIELD_OBJECTS).reduce(
    (flatEntityMaps, flatEntity) =>
      addFlatEntityToFlatEntityMapsOrThrow({ flatEntity, flatEntityMaps }),
    createEmptyFlatEntityMaps() as FlatEntityMaps<FlatObjectMetadata>,
  );

export const HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR: Record<string, string> =
  Object.fromEntries(
    Object.values(HIDDEN_FIELD_OBJECTS).map((flatObject) => [
      flatObject.nameSingular,
      flatObject.id,
    ]),
  );

const objectPermissions = (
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

const hidden = { canRead: false, canUpdate: false };

// The restricted role: some fields hidden, one object unreadable.
export const RESTRICTED_ROLE_PERMISSIONS: ObjectsPermissions = {
  [LISTING_ID]: objectPermissions({
    restrictedFields: {
      [HIDDEN_FIELD_FIELDS.listingBottomPrice.id]: hidden,
      [HIDDEN_FIELD_FIELDS.listingSecretOwner.id]: hidden,
      [HIDDEN_FIELD_FIELDS.listingName.id]: { canRead: true, canUpdate: false },
    },
  }),
  [MEMBER_ID]: objectPermissions({
    restrictedFields: { [HIDDEN_FIELD_FIELDS.memberSalary.id]: hidden },
  }),
  [NOTE_ID]: objectPermissions(),
  [TIMELINE_ACTIVITY_ID]: objectPermissions(),
  [HIDDEN_OBJECT_ID]: objectPermissions({ canReadObjectRecords: false }),
};

// The admin role: everything readable.
export const ADMIN_ROLE_PERMISSIONS: ObjectsPermissions = Object.fromEntries(
  Object.values(HIDDEN_FIELD_OBJECTS).map((flatObject) => [
    flatObject.id,
    objectPermissions(),
  ]),
);

// Row-level permission rules for the restricted role: it sees only the
// members whose hidden salary is at most 5000, and only the listings and
// notes whose name or title contains "mine".
export const ROW_LEVEL_USER_WORKSPACE_ID =
  '44444444-0000-4000-8000-000000000001';
export const ROW_LEVEL_ROLE_ID = '44444444-0000-4000-8000-000000000002';

const rowLevelPredicate = ({
  id,
  objectMetadataId,
  fieldMetadataId,
  operand,
  value,
}: {
  id: string;
  objectMetadataId: string;
  fieldMetadataId: string;
  operand: RowLevelPermissionPredicateOperand;
  value: string | number;
}): FlatRowLevelPermissionPredicate =>
  ({
    id,
    universalIdentifier: id,
    roleId: ROW_LEVEL_ROLE_ID,
    objectMetadataId,
    fieldMetadataId,
    operand,
    value,
    subFieldName: null,
    workspaceMemberFieldMetadataId: null,
    workspaceMemberSubFieldName: null,
    rowLevelPermissionPredicateGroupId: null,
    deletedAt: null,
  }) as unknown as FlatRowLevelPermissionPredicate;

export const ROW_LEVEL_PREDICATES = {
  memberSalaryAtMost5000: rowLevelPredicate({
    id: '44444444-0000-4000-8000-000000000003',
    objectMetadataId: MEMBER_ID,
    fieldMetadataId: HIDDEN_FIELD_FIELDS.memberSalary.id,
    operand: RowLevelPermissionPredicateOperand.LESS_THAN_OR_EQUAL,
    value: 5000,
  }),
  listingNameContainsMine: rowLevelPredicate({
    id: '44444444-0000-4000-8000-000000000004',
    objectMetadataId: LISTING_ID,
    fieldMetadataId: HIDDEN_FIELD_FIELDS.listingName.id,
    operand: RowLevelPermissionPredicateOperand.CONTAINS,
    value: 'mine',
  }),
  noteTitleContainsMine: rowLevelPredicate({
    id: '44444444-0000-4000-8000-000000000005',
    objectMetadataId: NOTE_ID,
    fieldMetadataId: HIDDEN_FIELD_FIELDS.noteTitle.id,
    operand: RowLevelPermissionPredicateOperand.CONTAINS,
    value: 'mine',
  }),
};

const flatEntityMapsOf = <TFlatEntity extends { universalIdentifier: string }>(
  flatEntities: TFlatEntity[],
) =>
  ({
    byUniversalIdentifier: Object.fromEntries(
      flatEntities.map((flatEntity) => [
        flatEntity.universalIdentifier,
        flatEntity,
      ]),
    ),
    universalIdentifierById: {},
    universalIdentifiersByApplicationId: {},
  }) as unknown as FlatEntityMaps<never>;

// The internal context and auth context a permission-checked query of the
// restricted role carries, with the given row-level predicates.
export const buildRowLevelPermissionContext = (
  predicates: FlatRowLevelPermissionPredicate[] = [],
): {
  internalContext: WorkspaceInternalContext;
  authContext: WorkspaceAuthContext;
} => ({
  internalContext: {
    workspaceId: 'workspace-id',
    flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
    flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
    flatRowLevelPermissionPredicateMaps: flatEntityMapsOf(predicates),
    flatRowLevelPermissionPredicateGroupMaps: flatEntityMapsOf([]),
    objectIdByNameSingular: HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR,
    userWorkspaceRoleMap: {
      [ROW_LEVEL_USER_WORKSPACE_ID]: ROW_LEVEL_ROLE_ID,
    },
  } as unknown as WorkspaceInternalContext,
  authContext: {
    type: 'user',
    userWorkspaceId: ROW_LEVEL_USER_WORKSPACE_ID,
    workspaceMember: { id: 'workspace-member-id' },
  } as unknown as WorkspaceAuthContext,
});
