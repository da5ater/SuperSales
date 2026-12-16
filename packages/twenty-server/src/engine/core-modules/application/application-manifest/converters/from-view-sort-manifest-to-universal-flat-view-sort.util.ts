import { type ViewSortManifest } from 'twenty-shared/application';

import { type UniversalFlatViewSort } from 'src/engine/workspace-manager/workspace-migration/universal-flat-entity/types/universal-flat-view-sort.type';

export const fromViewSortManifestToUniversalFlatViewSort = ({
  viewSortManifest,
  viewUniversalIdentifier,
  applicationUniversalIdentifier,
  now,
  position = 0,
}: {
  viewSortManifest: ViewSortManifest;
  viewUniversalIdentifier: string;
  applicationUniversalIdentifier: string;
  now: string;
  position?: number;
}): UniversalFlatViewSort => {
  // A view sort has no position column and a view reads its sorts in creation
  // order, so each sort is created one millisecond after the one before it.
  const createdAt = new Date(new Date(now).getTime() + position).toISOString();

  return {
    universalIdentifier: viewSortManifest.universalIdentifier,
    applicationUniversalIdentifier,
    fieldMetadataUniversalIdentifier:
      viewSortManifest.fieldMetadataUniversalIdentifier,
    viewUniversalIdentifier,
    direction: viewSortManifest.direction,
    createdAt,
    updatedAt: now,
    deletedAt: null,
  };
};
