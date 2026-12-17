import { formatMigrationBuildFailures } from 'src/engine/core-modules/application/application-install/utils/format-migration-build-failures.util';
import { WorkspaceMigrationBuilderException } from 'src/engine/workspace-manager/workspace-migration/exceptions/workspace-migration-builder-exception';

const systemFieldFailure = (name: string) => ({
  status: 'fail',
  type: 'update',
  metadataName: 'fieldMetadata',
  flatEntityMinimalInformation: {
    universalIdentifier: `uid-${name}`,
    name,
    objectMetadataUniversalIdentifier: 'object-1',
  },
  errors: [
    {
      code: 'FIELD_MUTATION_NOT_ALLOWED',
      message: 'System fields only allow updating: universalSettings, isActive',
    },
  ],
});

const buildException = (fieldNames: string[]) =>
  new WorkspaceMigrationBuilderException({
    status: 'fail',
    report: { fieldMetadata: fieldNames.map(systemFieldFailure) },
  } as unknown as ConstructorParameters<
    typeof WorkspaceMigrationBuilderException
  >[0]);

describe('formatMigrationBuildFailures', () => {
  it('should name the entity, its object and the error code for each failure', () => {
    expect(formatMigrationBuildFailures(buildException(['createdAt']))).toEqual(
      [
        '[fieldMetadata] update createdAt on object object-1: FIELD_MUTATION_NOT_ALLOWED System fields only allow updating: universalSettings, isActive',
      ],
    );
  });

  it('should list at most 20 failures and count the rest', () => {
    const names = Array.from({ length: 25 }, (_, index) => `field${index}`);
    const lines = formatMigrationBuildFailures(buildException(names));

    expect(lines).toHaveLength(21);
    expect(lines[20]).toBe('... and 5 more');
  });
});
