import { type FlatViewSort } from 'src/engine/metadata-modules/flat-view-sort/types/flat-view-sort.type';

// A view sort has no position column, and the database returns a view's sorts
// in no fixed order, so a multi-column sort could flip after any rewrite of
// the rows. Creation order is the order the sorts were added in.
export const sortFlatViewSortsInCreationOrder = (
  flatViewSorts: FlatViewSort[],
): FlatViewSort[] =>
  [...flatViewSorts].sort((first, second) => {
    const createdAtDifference =
      new Date(first.createdAt).getTime() -
      new Date(second.createdAt).getTime();

    if (createdAtDifference !== 0) {
      return createdAtDifference;
    }

    return first.id < second.id ? -1 : first.id > second.id ? 1 : 0;
  });
