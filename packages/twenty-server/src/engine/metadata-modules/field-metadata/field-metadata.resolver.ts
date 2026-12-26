import { UseFilters, UseGuards, UsePipes } from '@nestjs/common';
import { Args, Context, Mutation, Parent, ResolveField } from '@nestjs/graphql';

import { GraphQLJSON } from 'graphql-type-json';
import { PermissionFlagType } from 'twenty-shared/constants';
import { isDefined } from 'twenty-shared/utils';

import { MetadataResolver } from 'src/engine/api/graphql/graphql-config/decorators/metadata-resolver.decorator';
import { PreventNestToAutoLogGraphqlErrorsFilter } from 'src/engine/core-modules/graphql/filters/prevent-nest-to-auto-log-graphql-errors.filter';
import { ResolverValidationPipe } from 'src/engine/core-modules/graphql/pipes/resolver-validation.pipe';
import { ForbiddenError } from 'src/engine/core-modules/graphql/utils/graphql-errors.util';
import { I18nService } from 'src/engine/core-modules/i18n/i18n.service';
import { I18nContext } from 'src/engine/core-modules/i18n/types/i18n-context.type';
import { WorkspaceEntity } from 'src/engine/core-modules/workspace/workspace.entity';
import { type IDataloaders } from 'src/engine/dataloaders/dataloader.interface';
import { AuthWorkspace } from 'src/engine/decorators/auth/auth-workspace.decorator';
import { SettingsPermissionGuard } from 'src/engine/guards/settings-permission.guard';
import { WorkspaceAuthGuard } from 'src/engine/guards/workspace-auth.guard';
import { CreateOneFieldMetadataInput } from 'src/engine/metadata-modules/field-metadata/dtos/create-field.input';
import { DeleteOneFieldInput } from 'src/engine/metadata-modules/field-metadata/dtos/delete-field.input';
import { FieldMetadataDTO } from 'src/engine/metadata-modules/field-metadata/dtos/field-metadata.dto';
import { RelationDTO } from 'src/engine/metadata-modules/field-metadata/dtos/relation.dto';
import { UpdateOneFieldMetadataInput } from 'src/engine/metadata-modules/field-metadata/dtos/update-field.input';
import { FieldMetadataService } from 'src/engine/metadata-modules/field-metadata/services/field-metadata.service';
import { fieldMetadataGraphqlApiExceptionHandler } from 'src/engine/metadata-modules/field-metadata/utils/field-metadata-graphql-api-exception-handler.util';
import { resolveFieldMetadataOptions } from 'src/engine/metadata-modules/field-metadata/utils/resolve-field-metadata-options.util';
import { resolveFieldMetadataStandardOverride } from 'src/engine/metadata-modules/field-metadata/utils/resolve-field-metadata-standard-override.util';
import { fromFlatFieldMetadataToFieldMetadataDto } from 'src/engine/metadata-modules/flat-field-metadata/utils/from-flat-field-metadata-to-field-metadata-dto.util';
import { PermissionsGraphqlApiExceptionFilter } from 'src/engine/metadata-modules/permissions/utils/permissions-graphql-api-exception.filter';

// Keep @Parent() structurally typed so ResolverValidationPipe does not validate
// FieldMetadataDTO date decorators on already-loaded parent records.
const REFERRAL_AGREEMENT_FIELDS = new Set([
  '79523234-64da-54a0-8318-88f3f086bc4d',
  '661e5e32-72e6-5268-bad4-158839175f80',
  '383c470d-ec68-59ce-a4bc-dd2cdf4a000e',
  '856816d6-fc10-5b7b-ab4c-7578a05e85d2',
  '8149e82e-1a10-54bc-bf7d-662302b6efc2',
  'd069f600-4bb8-5d5f-ac80-a2b3cb07e16d',
  '659f21c1-58cf-543e-80df-0b6f1d52e12c',
]);

type FieldMetadataStandardOverrideParent = Parameters<
  typeof resolveFieldMetadataStandardOverride
>[0];

@UseGuards(WorkspaceAuthGuard)
@UsePipes(ResolverValidationPipe)
@MetadataResolver(() => FieldMetadataDTO)
@UseFilters(
  PermissionsGraphqlApiExceptionFilter,
  PreventNestToAutoLogGraphqlErrorsFilter,
)
export class FieldMetadataResolver {
  constructor(
    private readonly fieldMetadataService: FieldMetadataService,
    private readonly i18nService: I18nService,
  ) {}

  @ResolveField(() => Boolean, { nullable: true })
  isUIReadOnly(
    @Parent() field: Pick<FieldMetadataDTO, 'universalIdentifier' | 'isUIReadOnly'>,
  ) {
    return REFERRAL_AGREEMENT_FIELDS.has(field.universalIdentifier)
      ? true
      : field.isUIReadOnly;
  }

  @ResolveField(() => String, { nullable: true })
  async label(
    @Parent() fieldMetadata: FieldMetadataStandardOverrideParent,
    @Context() context: I18nContext,
  ): Promise<string> {
    const i18n = this.i18nService.getI18nInstance(context.req.locale);

    return resolveFieldMetadataStandardOverride(
      fieldMetadata,
      'label',
      context.req.locale,
      i18n,
    );
  }

  @ResolveField(() => String, { nullable: true })
  async description(
    @Parent() fieldMetadata: FieldMetadataStandardOverrideParent,
    @Context() context: I18nContext,
  ): Promise<string> {
    const i18n = this.i18nService.getI18nInstance(context.req.locale);

    return resolveFieldMetadataStandardOverride(
      fieldMetadata,
      'description',
      context.req.locale,
      i18n,
    );
  }

  @ResolveField(() => GraphQLJSON, { nullable: true })
  options(
    @Parent() fieldMetadata: Pick<
      FieldMetadataDTO,
      'universalIdentifier' | 'options'
    >,
    @Context() context: I18nContext,
  ) {
    return resolveFieldMetadataOptions(fieldMetadata, context.req.locale);
  }

  @ResolveField(() => String, { nullable: true })
  async icon(
    @Parent() fieldMetadata: FieldMetadataStandardOverrideParent,
    @Context() context: I18nContext,
  ): Promise<string> {
    const i18n = this.i18nService.getI18nInstance(context.req.locale);

    return resolveFieldMetadataStandardOverride(
      fieldMetadata,
      'icon',
      context.req.locale,
      i18n,
    );
  }

  @UseGuards(SettingsPermissionGuard(PermissionFlagType.DATA_MODEL))
  @Mutation(() => FieldMetadataDTO)
  async createOneField(
    @Args('input') input: CreateOneFieldMetadataInput,
    @AuthWorkspace() { id: workspaceId }: WorkspaceEntity,
  ) {
    try {
      const flatFieldMetadata = await this.fieldMetadataService.createOneField({
        createFieldInput: input.field,
        workspaceId,
      });

      return fromFlatFieldMetadataToFieldMetadataDto(flatFieldMetadata);
    } catch (error) {
      return fieldMetadataGraphqlApiExceptionHandler(error);
    }
  }

  @UseGuards(SettingsPermissionGuard(PermissionFlagType.DATA_MODEL))
  @Mutation(() => FieldMetadataDTO)
  async updateOneField(
    @Args('input') input: UpdateOneFieldMetadataInput,
    @AuthWorkspace() { id: workspaceId }: WorkspaceEntity,
  ) {
    try {
      const flatFieldMetadata = await this.fieldMetadataService.updateOneField({
        updateFieldInput: { ...input.update, id: input.id },
        workspaceId,
      });

      return fromFlatFieldMetadataToFieldMetadataDto(flatFieldMetadata);
    } catch (error) {
      fieldMetadataGraphqlApiExceptionHandler(error);
    }
  }

  @UseGuards(SettingsPermissionGuard(PermissionFlagType.DATA_MODEL))
  @Mutation(() => FieldMetadataDTO)
  async deleteOneField(
    @Args('input') deleteOneFieldInput: DeleteOneFieldInput,
    @AuthWorkspace() { id: workspaceId }: WorkspaceEntity,
  ) {
    if (!isDefined(workspaceId)) {
      throw new ForbiddenError('Could not retrieve workspace ID');
    }

    try {
      const flatFieldMetadata = await this.fieldMetadataService.deleteOneField({
        deleteOneFieldInput,
        workspaceId,
      });

      return fromFlatFieldMetadataToFieldMetadataDto(flatFieldMetadata);
    } catch (error) {
      fieldMetadataGraphqlApiExceptionHandler(error);
    }
  }

  @ResolveField(() => RelationDTO, { nullable: true })
  async relation(
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Parent()
    {
      id: fieldMetadataId,
      objectMetadataId,
    }: Pick<FieldMetadataDTO, 'id' | 'objectMetadataId'>,
    @Context() context: { loaders: IDataloaders },
  ): Promise<RelationDTO | null> {
    try {
      return await context.loaders.relationLoader.load({
        fieldMetadataId,
        objectMetadataId,
        workspaceId: workspace.id,
      });
    } catch (error) {
      return fieldMetadataGraphqlApiExceptionHandler(error);
    }
  }

  @ResolveField(() => [RelationDTO], { nullable: true })
  async morphRelations(
    @AuthWorkspace() workspace: WorkspaceEntity,
    @Parent()
    {
      id: fieldMetadataId,
      objectMetadataId,
    }: Pick<FieldMetadataDTO, 'id' | 'objectMetadataId'>,
    @Context() context: { loaders: IDataloaders },
  ): Promise<RelationDTO[] | null> {
    try {
      return await context.loaders.morphRelationLoader.load({
        fieldMetadataId,
        objectMetadataId,
        workspaceId: workspace.id,
      });
    } catch (error) {
      return fieldMetadataGraphqlApiExceptionHandler(error);
    }
  }
}
