import { type ObjectsPermissions } from 'twenty-shared/types';

import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/metadata-modules/permissions/permissions.exception';
import {
  ADMIN_ROLE_PERMISSIONS,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import {
  stripHiddenFieldsFromTimelineActivities,
  validateTimelineActivitiesAreNotReadRawOrThrow,
} from 'src/engine/twenty-orm/utils/strip-hidden-fields-from-timeline-activities.util';

const listingUpdatedActivity = () => ({
  id: 'activity-1',
  name: 'listing.updated',
  linkedObjectMetadataId: null,
  properties: {
    diff: {
      name: { before: 'Old', after: 'New' },
      bottomPrice: {
        before: { amountMicros: 1, currencyCode: 'EGP' },
        after: { amountMicros: 2, currencyCode: 'EGP' },
      },
      secretOwnerId: { before: null, after: 'member-1' },
      ownerId: { before: null, after: 'member-2' },
    },
  },
});

const strip = <TResult>({
  result,
  objectMetadata = HIDDEN_FIELD_OBJECTS.timelineActivity,
  objectsPermissions = RESTRICTED_ROLE_PERMISSIONS,
  shouldBypassPermissionChecks = false,
}: {
  result: TResult;
  objectMetadata?: FlatObjectMetadata;
  objectsPermissions?: ObjectsPermissions;
  shouldBypassPermissionChecks?: boolean;
}) =>
  stripHiddenFieldsFromTimelineActivities({
    result,
    objectMetadata,
    objectsPermissions,
    shouldBypassPermissionChecks,
    internalContext: {
      flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
      flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
      objectIdByNameSingular: HIDDEN_FIELD_OBJECT_ID_BY_NAME_SINGULAR,
    },
  });

describe('stripHiddenFieldsFromTimelineActivities', () => {
  it('should drop only the diff keys of fields the role cannot read', () => {
    const [activity] = strip({ result: [listingUpdatedActivity()] });

    expect(activity).toEqual({
      ...listingUpdatedActivity(),
      properties: {
        diff: {
          name: { before: 'Old', after: 'New' },
          ownerId: { before: null, after: 'member-2' },
        },
      },
    });
  });

  it('should strip a single record the same way', () => {
    const activity = strip({ result: listingUpdatedActivity() });

    expect(Object.keys(activity.properties.diff)).toEqual(['name', 'ownerId']);
  });

  it('should leave null and empty results alone', () => {
    expect(strip({ result: null })).toBeNull();
    expect(strip({ result: [] })).toEqual([]);
  });

  it('should not mutate the records it is given', () => {
    const records = [listingUpdatedActivity()];

    strip({ result: records });

    expect(records).toEqual([listingUpdatedActivity()]);
  });

  it('should use the linked object for linked note and task activities', () => {
    const [activity] = strip({
      result: [
        {
          name: 'linked-note.updated',
          linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.note.id,
          properties: { diff: { title: { before: 'a', after: 'b' } } },
        },
        {
          name: 'linked-note.updated',
          linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.listing.id,
          properties: { diff: { bottomPrice: { before: 1, after: 2 } } },
        },
      ],
    });

    expect(activity.properties).toEqual({
      diff: { title: { before: 'a', after: 'b' } },
    });
  });

  it('should drop hidden keys of a linked activity whose linked object has hidden fields', () => {
    const [, activity] = strip({
      result: [
        {
          name: 'linked-note.updated',
          linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.note.id,
          properties: { diff: {} },
        },
        {
          name: 'linked-task.updated',
          linkedObjectMetadataId: HIDDEN_FIELD_OBJECTS.member.id,
          properties: { diff: { name: 'x', salary: { before: 1, after: 2 } } },
        },
      ],
    });

    expect(activity.properties).toEqual({ diff: { name: 'x' } });
  });

  it.each([
    ['an object the role cannot read', 'hiddenObject.updated'],
    ['an unknown object', 'unknownObject.updated'],
    ['a name with no object prefix', undefined],
  ])('should drop the whole diff for %s', (_label, name) => {
    const [activity] = strip({
      result: [
        {
          id: 'activity-1',
          name,
          properties: { diff: { name: { before: 'a', after: 'b' } } },
        },
      ],
    });

    expect(activity).toEqual({ id: 'activity-1', name, properties: {} });
  });

  it('should drop the whole diff of a linked activity without a linked object', () => {
    const [activity] = strip({
      result: [
        {
          name: 'linked-note.created',
          properties: { diff: { title: { before: null, after: 'a' } } },
        },
      ],
    });

    expect(activity.properties).toEqual({});
  });

  it('should drop the cached title of a linked record the role cannot read', () => {
    const linkedActivity = (linkedObjectMetadataId: string) => ({
      id: 'activity-linked',
      name: 'linked-note.created',
      linkedObjectMetadataId,
      linkedRecordCachedName: 'Secret note title',
    });

    expect(
      strip({
        result: [linkedActivity(HIDDEN_FIELD_OBJECTS.hiddenObject.id)],
      })[0],
    ).toEqual({
      ...linkedActivity(HIDDEN_FIELD_OBJECTS.hiddenObject.id),
      linkedRecordCachedName: null,
    });
    expect(
      strip({ result: [linkedActivity(HIDDEN_FIELD_OBJECTS.note.id)] })[0],
    ).toEqual(linkedActivity(HIDDEN_FIELD_OBJECTS.note.id));
    expect(
      strip({
        result: [linkedActivity(HIDDEN_FIELD_OBJECTS.hiddenObject.id)],
        objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      })[0],
    ).toEqual(linkedActivity(HIDDEN_FIELD_OBJECTS.hiddenObject.id));
  });

  it('should drop a cached title read without the row name when whose record it is stays unknown', () => {
    const activity = {
      id: 'activity-no-name',
      linkedRecordCachedName: 'Secret note title',
    };

    expect(strip({ result: activity })).toEqual({
      ...activity,
      linkedRecordCachedName: null,
    });
  });

  it('should keep the cached name of an activity on the record itself', () => {
    const activity = {
      id: 'activity-own',
      name: 'hiddenObject.created',
      linkedObjectMetadataId: null,
      linkedRecordCachedName: 'Own name',
    };

    expect(strip({ result: activity })).toEqual(activity);
  });

  it('should keep activities whose properties were not selected', () => {
    const records = [{ id: 'activity-1', name: 'listing.updated' }];

    expect(strip({ result: records })).toEqual(records);
  });

  it('should keep every diff key for a role with no hidden fields', () => {
    expect(
      strip({
        result: [listingUpdatedActivity()],
        objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      }),
    ).toEqual([listingUpdatedActivity()]);
  });

  it('should keep every diff key when permission checks are bypassed', () => {
    expect(
      strip({
        result: [listingUpdatedActivity()],
        shouldBypassPermissionChecks: true,
      }),
    ).toEqual([listingUpdatedActivity()]);
  });

  it('should leave records of other objects alone', () => {
    const records = [{ id: 'listing-1', properties: { diff: { a: 1 } } }];

    expect(
      strip({ result: records, objectMetadata: HIDDEN_FIELD_OBJECTS.listing }),
    ).toBe(records);
  });
});

describe('validateTimelineActivitiesAreNotReadRawOrThrow', () => {
  it('should refuse raw timeline activity records for a permission-checked query', () => {
    let thrownError: unknown;

    try {
      validateTimelineActivitiesAreNotReadRawOrThrow({
        objectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        shouldBypassPermissionChecks: false,
      });
    } catch (error) {
      thrownError = error;
    }

    expect(thrownError).toBeInstanceOf(PermissionsException);
    expect((thrownError as PermissionsException).code).toBe(
      PermissionsExceptionCode.PERMISSION_DENIED,
    );
  });

  it('should allow raw records of other objects and bypassed queries', () => {
    expect(() =>
      validateTimelineActivitiesAreNotReadRawOrThrow({
        objectMetadata: HIDDEN_FIELD_OBJECTS.listing,
        shouldBypassPermissionChecks: false,
      }),
    ).not.toThrow();
    expect(() =>
      validateTimelineActivitiesAreNotReadRawOrThrow({
        objectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
        shouldBypassPermissionChecks: true,
      }),
    ).not.toThrow();
  });
});
