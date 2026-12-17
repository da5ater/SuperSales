import { STANDARD_OBJECTS } from 'twenty-shared/metadata';
import { type ObjectsPermissions } from 'twenty-shared/types';

import { type FlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/types/flat-entity-maps.type';
import { type FlatFieldMetadata } from 'src/engine/metadata-modules/flat-field-metadata/types/flat-field-metadata.type';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';
import { buildObjectIdByNameMaps } from 'src/engine/metadata-modules/flat-object-metadata/utils/build-object-id-by-name-maps.util';
import { type ObjectRecordSubscriptionEvent } from 'src/engine/subscriptions/types/object-record-subscription-event.type';
import { stripHiddenFieldsFromTimelineActivities } from 'src/engine/twenty-orm/utils/strip-hidden-fields-from-timeline-activities.util';

type TimelineActivityEventProperties = {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  diff?: {
    properties?: { before?: unknown; after?: unknown };
  } & Record<string, unknown>;
};

// Subscribers to timelineActivity get each written history row, whose
// properties.diff holds the before/after values of another object's
// fields. They get the same diff keys a read returns to their role: the
// row before and after the write, and the event's own diff of the
// properties column.
export const stripHiddenFieldsFromTimelineActivityEvent = ({
  event,
  objectMetadata,
  objectsPermissions,
  flatObjectMetadataMaps,
  flatFieldMetadataMaps,
}: {
  event: ObjectRecordSubscriptionEvent;
  objectMetadata: FlatObjectMetadata;
  objectsPermissions: ObjectsPermissions;
  flatObjectMetadataMaps: FlatEntityMaps<FlatObjectMetadata>;
  flatFieldMetadataMaps: FlatEntityMaps<FlatFieldMetadata>;
}): ObjectRecordSubscriptionEvent => {
  if (
    objectMetadata.universalIdentifier !==
    STANDARD_OBJECTS.timelineActivity.universalIdentifier
  ) {
    return event;
  }

  const internalContext = {
    flatObjectMetadataMaps,
    flatFieldMetadataMaps,
    objectIdByNameSingular: buildObjectIdByNameMaps(flatObjectMetadataMaps)
      .idByNameSingular,
  };

  const strip = <TRecord>(record: TRecord): TRecord =>
    stripHiddenFieldsFromTimelineActivities({
      result: record,
      objectMetadata,
      objectsPermissions,
      shouldBypassPermissionChecks: false,
      internalContext,
    });

  const properties = event.properties as TimelineActivityEventProperties;

  // The row names the object the diff belongs to.
  const record = properties.after ?? properties.before ?? {};

  const stripPropertiesValue = (value: unknown) =>
    strip({ ...record, properties: value }).properties;

  const diffOfProperties = properties.diff?.properties;

  return {
    ...event,
    properties: {
      ...properties,
      ...('before' in properties && { before: strip(properties.before) }),
      ...('after' in properties && { after: strip(properties.after) }),
      ...(diffOfProperties !== undefined && {
        diff: {
          ...properties.diff,
          properties: {
            ...diffOfProperties,
            ...('before' in diffOfProperties && {
              before: stripPropertiesValue(diffOfProperties.before),
            }),
            ...('after' in diffOfProperties && {
              after: stripPropertiesValue(diffOfProperties.after),
            }),
          },
        },
      }),
    },
  } as ObjectRecordSubscriptionEvent;
};
