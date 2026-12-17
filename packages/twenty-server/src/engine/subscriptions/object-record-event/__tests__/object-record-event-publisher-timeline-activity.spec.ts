import { type ObjectsPermissions } from 'twenty-shared/types';

import { type ProcessNestedRelationsHelper } from 'src/engine/api/common/common-nested-relations-processor/process-nested-relations.helper';
import { CommonSelectFieldsHelper } from 'src/engine/api/common/common-select-fields/common-select-fields-helper';
import { type WorkspaceManyOrAllFlatEntityMapsCacheService } from 'src/engine/metadata-modules/flat-entity/services/workspace-many-or-all-flat-entity-maps-cache.service';
import { type EventStreamService } from 'src/engine/subscriptions/event-stream.service';
import { ObjectRecordEventPublisher } from 'src/engine/subscriptions/object-record-event/object-record-event-publisher';
import { type SubscriptionService } from 'src/engine/subscriptions/subscription.service';
import { type EventStreamData } from 'src/engine/subscriptions/types/event-stream-data.type';
import { type GlobalWorkspaceOrmManager } from 'src/engine/twenty-orm/global-workspace-datasource/global-workspace-orm.manager';
import {
  ADMIN_ROLE_PERMISSIONS,
  HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
  HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
  HIDDEN_FIELD_OBJECTS,
  RESTRICTED_ROLE_PERMISSIONS,
  ROW_LEVEL_PREDICATES,
  ROW_LEVEL_ROLE_ID,
} from 'src/engine/twenty-orm/__mocks__/hidden-field-permissions.mock';
import { type FlatRowLevelPermissionPredicate } from 'src/engine/metadata-modules/row-level-permission-predicate/types/flat-row-level-permission-predicate.type';
import { type WorkspaceCacheService } from 'src/engine/workspace-cache/services/workspace-cache.service';
import { type WorkspaceEventBatch } from 'src/engine/workspace-event-emitter/types/workspace-event-batch.type';

// Subscribers to timelineActivity receive each new or changed history row.
// Its properties.diff holds the before/after values of the listing's
// fields, so a subscriber must get only the keys of fields its role can
// read on the listing, as it does when it reads the rows.

const WORKSPACE_ID = 'workspace-id';
const STREAM_CHANNEL_ID = 'stream-channel-id';
const USER_WORKSPACE_ID = 'user-workspace-id';
// The mock's row-level predicates belong to this role.
const ROLE_ID = ROW_LEVEL_ROLE_ID;

const listingDiff = {
  name: { before: 'Old villa', after: 'Villa' },
  bottomPrice: {
    before: { amountMicros: 1_000_000, currencyCode: 'EGP' },
    after: { amountMicros: 2_000_000, currencyCode: 'EGP' },
  },
  secretOwnerId: { before: null, after: 'member-id' },
};

const timelineActivity = (diff: object) => ({
  id: 'timeline-activity-id',
  name: 'listing.updated',
  properties: { diff },
});

const publishTimelineActivityEvent = async ({
  objectsPermissions,
  event,
  predicates = [],
  expectPublished = true,
}: {
  objectsPermissions: ObjectsPermissions;
  event: object;
  predicates?: FlatRowLevelPermissionPredicate[];
  expectPublished?: boolean;
}) => {
  const publishToEventStream = jest.fn().mockResolvedValue(undefined);

  const streamData: EventStreamData = {
    authContext: { userWorkspaceId: USER_WORKSPACE_ID },
    workspaceId: WORKSPACE_ID,
    queries: {
      'query-1': { objectNameSingular: 'timelineActivity', variables: {} },
    },
    createdAt: Date.now(),
  };

  const emptyMaps = {
    byId: {},
    byUniversalIdentifier: {},
    idByUniversalIdentifier: {},
    universalIdentifiersByApplicationId: {},
  };

  const publisher = new ObjectRecordEventPublisher(
    { publishToEventStream } as unknown as SubscriptionService,
    {
      getActiveStreamIds: jest.fn().mockResolvedValue([STREAM_CHANNEL_ID]),
      getStreamsData: jest
        .fn()
        .mockResolvedValue(new Map([[STREAM_CHANNEL_ID, streamData]])),
      removeFromActiveStreams: jest.fn(),
    } as unknown as EventStreamService,
    {
      getOrRecompute: jest.fn().mockResolvedValue({
        flatWorkspaceMemberMaps: { byId: {}, idByUserId: {} },
        flatRowLevelPermissionPredicateMaps: {
          ...emptyMaps,
          byUniversalIdentifier: Object.fromEntries(
            predicates.map((predicate) => [
              predicate.universalIdentifier,
              predicate,
            ]),
          ),
        },
        flatRowLevelPermissionPredicateGroupMaps: emptyMaps,
        flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
        flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
        userWorkspaceRoleMap: { [USER_WORKSPACE_ID]: ROLE_ID },
        rolesPermissions: { [ROLE_ID]: objectsPermissions },
      }),
    } as unknown as WorkspaceCacheService,
    {
      processNestedRelations: jest.fn(),
    } as unknown as ProcessNestedRelationsHelper,
    {
      getOrRecomputeManyOrAllFlatEntityMaps: jest.fn().mockResolvedValue({
        flatObjectMetadataMaps: HIDDEN_FIELD_FLAT_OBJECT_METADATA_MAPS,
        flatFieldMetadataMaps: HIDDEN_FIELD_FLAT_FIELD_METADATA_MAPS,
      }),
    } as unknown as WorkspaceManyOrAllFlatEntityMapsCacheService,
    {
      getGlobalWorkspaceDataSourceReplica: jest.fn().mockResolvedValue({}),
    } as unknown as GlobalWorkspaceOrmManager,
    new CommonSelectFieldsHelper(),
  );

  const eventBatch = {
    name: 'timelineActivity.updated',
    workspaceId: WORKSPACE_ID,
    objectMetadata: HIDDEN_FIELD_OBJECTS.timelineActivity,
    events: [event],
  };

  await publisher.publish(eventBatch as unknown as WorkspaceEventBatch<never>);

  if (!expectPublished) {
    expect(publishToEventStream).not.toHaveBeenCalled();

    return undefined;
  }

  expect(publishToEventStream).toHaveBeenCalledTimes(1);

  return publishToEventStream.mock.calls[0][0].payload
    .objectRecordEventsWithQueryIds[0].objectRecordEvent.properties;
};

const updateEvent = {
  recordId: 'timeline-activity-id',
  properties: {
    before: timelineActivity({ name: listingDiff.name }),
    after: timelineActivity(listingDiff),
    updatedFields: ['properties'],
    diff: {
      properties: {
        before: { diff: { name: listingDiff.name } },
        after: { diff: listingDiff },
      },
    },
  },
};

describe('ObjectRecordEventPublisher on timeline activity events', () => {
  it('should send a subscriber only the history keys of fields its role can read', async () => {
    const properties = await publishTimelineActivityEvent({
      objectsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      event: updateEvent,
    });

    expect(properties.after.properties.diff).toEqual({
      name: listingDiff.name,
    });
    expect(properties.before.properties.diff).toEqual({
      name: listingDiff.name,
    });
    expect(properties.diff.properties.after).toEqual({
      diff: { name: listingDiff.name },
    });
    expect(JSON.stringify(properties)).not.toContain('bottomPrice');
    expect(JSON.stringify(properties)).not.toContain('secretOwnerId');
  });

  it('should send the whole history to a role with no hidden fields', async () => {
    const properties = await publishTimelineActivityEvent({
      objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      event: updateEvent,
    });

    expect(properties.after.properties.diff).toEqual(listingDiff);
    expect(properties.diff.properties.after).toEqual({ diff: listingDiff });
  });

  it('should strip the history of a created timeline activity', async () => {
    const properties = await publishTimelineActivityEvent({
      objectsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      event: {
        recordId: 'timeline-activity-id',
        properties: { after: timelineActivity(listingDiff) },
      },
    });

    expect(properties.after.properties.diff).toEqual({
      name: listingDiff.name,
    });
  });

  // The event alone cannot tell whether the subscriber's row-level rules
  // let it see the diffed listing, so the diff is left out (fail closed).
  it('should leave out the history of an object the subscriber has row-level rules on', async () => {
    const properties = await publishTimelineActivityEvent({
      objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      predicates: [ROW_LEVEL_PREDICATES.listingNameContainsMine],
      event: updateEvent,
    });

    expect(properties.after.properties).toEqual({});
    expect(properties.before.properties).toEqual({});
    expect(properties.diff.properties.after).toEqual({});
    expect(JSON.stringify(properties)).not.toContain('Villa');
  });

  it('should keep the history when the row-level rules are on another object', async () => {
    const properties = await publishTimelineActivityEvent({
      objectsPermissions: ADMIN_ROLE_PERMISSIONS,
      predicates: [ROW_LEVEL_PREDICATES.noteTitleContainsMine],
      event: updateEvent,
    });

    expect(properties.after.properties.diff).toEqual(listingDiff);
  });

  // A history row belongs to the record in its target columns: a role that
  // can't read that object gets no event for it, as it gets no row on read.
  it('should send nothing for a history row of an object the role cannot read', async () => {
    const withMemberTarget = {
      recordId: 'timeline-activity-id',
      properties: {
        after: { ...timelineActivity(listingDiff), targetMemberId: 'member-1' },
      },
    };

    await publishTimelineActivityEvent({
      objectsPermissions: {
        ...RESTRICTED_ROLE_PERMISSIONS,
        [HIDDEN_FIELD_OBJECTS.member.id]: {
          ...RESTRICTED_ROLE_PERMISSIONS[HIDDEN_FIELD_OBJECTS.member.id],
          canReadObjectRecords: false,
        },
      },
      event: withMemberTarget,
      expectPublished: false,
    });

    const properties = await publishTimelineActivityEvent({
      objectsPermissions: RESTRICTED_ROLE_PERMISSIONS,
      event: withMemberTarget,
    });

    expect(properties.after.targetMemberId).toBe('member-1');
  });
});
