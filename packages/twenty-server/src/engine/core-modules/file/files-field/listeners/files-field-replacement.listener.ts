import { Injectable } from '@nestjs/common';

import { type ObjectRecordUpdateEvent } from 'twenty-shared/database-events';
import { FieldMetadataType } from 'twenty-shared/types';
import { isDefined } from 'twenty-shared/utils';

import { OnDatabaseBatchEvent } from 'src/engine/api/graphql/graphql-query-runner/decorators/on-database-batch-event.decorator';
import { DatabaseEventAction } from 'src/engine/api/graphql/graphql-query-runner/enums/database-event-action';
import { getFlatFieldsFromFlatObjectMetadata } from 'src/engine/api/graphql/workspace-schema-builder/utils/get-flat-fields-for-flat-object-metadata.util';
import {
  FilesFieldDeletionJob,
  FilesFieldDeletionJobData,
} from 'src/engine/core-modules/file/files-field/jobs/files-field-deletion.job';
import { getRemovedFilesFieldFileIds } from 'src/engine/core-modules/file/files-field/utils/get-removed-files-field-file-ids.util';
import { InjectMessageQueue } from 'src/engine/core-modules/message-queue/decorators/message-queue.decorator';
import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { MessageQueueService } from 'src/engine/core-modules/message-queue/services/message-queue.service';
import { WorkspaceManyOrAllFlatEntityMapsCacheService } from 'src/engine/metadata-modules/flat-entity/services/workspace-many-or-all-flat-entity-maps-cache.service';
import { findFlatEntityByIdInFlatEntityMaps } from 'src/engine/metadata-modules/flat-entity/utils/find-flat-entity-by-id-in-flat-entity-maps.util';
import { buildObjectIdByNameMaps } from 'src/engine/metadata-modules/flat-object-metadata/utils/build-object-id-by-name-maps.util';
import { WorkspaceEventBatch } from 'src/engine/workspace-event-emitter/types/workspace-event-batch.type';

// Al-Amin (issue #95): an update that takes a file off a FILES field (a replaced photo, a removed
// attachment) only soft-deletes the file's row; its bytes stayed in storage until the record was destroyed,
// and a destroy no longer sees a file the record dropped. This queues those files for deletion through the
// same job FilesFieldDeletionListener uses on destroy, with the same timing (the event is emitted as the
// update runs). A file taken off a field can never be put back (only temporary uploads can be added), so
// deleting it loses nothing a record still holds.
@Injectable()
export class FilesFieldReplacementListener {
  constructor(
    @InjectMessageQueue(MessageQueue.deleteCascadeQueue)
    private readonly messageQueueService: MessageQueueService,
    private readonly workspaceManyOrAllFlatEntityMapsCacheService: WorkspaceManyOrAllFlatEntityMapsCacheService,
  ) {}

  @OnDatabaseBatchEvent('*', DatabaseEventAction.UPDATED)
  async handleUpdatedEvent(
    payload: WorkspaceEventBatch<ObjectRecordUpdateEvent>,
  ) {
    const filesFieldNames = await this.getFilesFieldNames(payload);

    if (filesFieldNames.length === 0) {
      return;
    }

    const fileIds = new Set<string>();

    for (const event of payload.events) {
      for (const fileId of getRemovedFilesFieldFileIds({
        before: event.properties.before as Record<string, unknown>,
        after: event.properties.after as Record<string, unknown>,
        filesFieldNames,
      })) {
        fileIds.add(fileId);
      }
    }

    if (fileIds.size > 0) {
      await this.messageQueueService.add<FilesFieldDeletionJobData>(
        FilesFieldDeletionJob.name,
        { workspaceId: payload.workspaceId, fileIds: Array.from(fileIds) },
      );
    }
  }

  private async getFilesFieldNames(
    payload: WorkspaceEventBatch<ObjectRecordUpdateEvent>,
  ): Promise<string[]> {
    const { flatObjectMetadataMaps, flatFieldMetadataMaps } =
      await this.workspaceManyOrAllFlatEntityMapsCacheService.getOrRecomputeManyOrAllFlatEntityMaps(
        {
          workspaceId: payload.workspaceId,
          flatMapsKeys: ['flatObjectMetadataMaps', 'flatFieldMetadataMaps'],
        },
      );

    const objectId = buildObjectIdByNameMaps(flatObjectMetadataMaps)
      .idByNameSingular[payload.objectMetadata.nameSingular];

    if (!isDefined(objectId)) {
      return [];
    }

    const flatObjectMetadata = findFlatEntityByIdInFlatEntityMaps({
      flatEntityId: objectId,
      flatEntityMaps: flatObjectMetadataMaps,
    });

    if (!isDefined(flatObjectMetadata)) {
      return [];
    }

    return getFlatFieldsFromFlatObjectMetadata(
      flatObjectMetadata,
      flatFieldMetadataMaps,
    )
      .filter((field) => field.type === FieldMetadataType.FILES)
      .map((field) => field.name);
  }
}
