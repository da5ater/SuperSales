import { type WorkspaceMigrationBuilderException } from 'src/engine/workspace-manager/workspace-migration/exceptions/workspace-migration-builder-exception';

const MAX_LISTED_FAILURES = 20;

// The exception message alone ("Validation errors occurred ...") does not say what failed: an app upgrade can be
// refused for a single field property, and finding which meant reading the report by hand.
export const formatMigrationBuildFailures = (
  error: WorkspaceMigrationBuilderException,
): string[] => {
  const lines: string[] = [];

  for (const [metadataName, failures] of Object.entries(
    error.failedWorkspaceMigrationBuildResult.report,
  )) {
    for (const failure of failures ?? []) {
      const entity = failure.flatEntityMinimalInformation as Record<
        string,
        unknown
      >;
      const target = [
        entity.name ?? entity.universalIdentifier,
        entity.objectMetadataUniversalIdentifier
          ? `on object ${entity.objectMetadataUniversalIdentifier}`
          : null,
      ]
        .filter(Boolean)
        .join(' ');

      for (const validationError of failure.errors ?? []) {
        lines.push(
          `[${metadataName}] ${failure.type} ${target}: ${validationError.code} ${validationError.message}`,
        );
      }
    }
  }

  if (lines.length <= MAX_LISTED_FAILURES) {
    return lines;
  }

  return [
    ...lines.slice(0, MAX_LISTED_FAILURES),
    `... and ${lines.length - MAX_LISTED_FAILURES} more`,
  ];
};
