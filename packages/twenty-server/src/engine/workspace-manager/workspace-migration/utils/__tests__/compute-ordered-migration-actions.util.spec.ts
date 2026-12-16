import { createEmptyOrchestratorActionsReport } from 'src/engine/workspace-manager/workspace-migration/constant/empty-orchestrator-actions-report.constant';
import { type OrchestratorActionsReport } from 'src/engine/workspace-manager/workspace-migration/types/workspace-migration-orchestrator.type';
import { computeOrderedMigrationActions } from 'src/engine/workspace-manager/workspace-migration/utils/compute-ordered-migration-actions.util';

describe('computeOrderedMigrationActions', () => {
  // A sort recreated on the same field under a new universal identifier
  // would hit the (viewId, fieldMetadataId) unique index if the old row
  // were still there when the new one is inserted.
  it('should delete view sorts before creating them', () => {
    const report: OrchestratorActionsReport =
      createEmptyOrchestratorActionsReport();
    const deleteAction = { type: 'delete', metadataName: 'viewSort' };
    const createAction = { type: 'create', metadataName: 'viewSort' };

    (report.viewSort.delete as unknown[]).push(deleteAction);
    (report.viewSort.create as unknown[]).push(createAction);

    const ordered = computeOrderedMigrationActions(report) as unknown[];

    expect(ordered.indexOf(deleteAction)).toBeLessThan(
      ordered.indexOf(createAction),
    );
  });
});
