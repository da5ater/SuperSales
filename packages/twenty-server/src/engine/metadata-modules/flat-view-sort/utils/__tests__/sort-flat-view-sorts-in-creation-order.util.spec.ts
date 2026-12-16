import { type FlatViewSort } from 'src/engine/metadata-modules/flat-view-sort/types/flat-view-sort.type';
import { sortFlatViewSortsInCreationOrder } from 'src/engine/metadata-modules/flat-view-sort/utils/sort-flat-view-sorts-in-creation-order.util';

const viewSort = (id: string, createdAt: string) =>
  ({ id, createdAt }) as FlatViewSort;

describe('sortFlatViewSortsInCreationOrder', () => {
  it('should return sorts in creation order whatever order they come in', () => {
    const sorted = sortFlatViewSortsInCreationOrder([
      viewSort('a', '2026-01-01T00:00:00.002Z'),
      viewSort('b', '2026-01-01T00:00:00.000Z'),
      viewSort('c', '2026-01-01T00:00:00.001Z'),
    ]);

    expect(sorted.map(({ id }) => id)).toEqual(['b', 'c', 'a']);
  });

  it('should order sorts created at the same time by id so the order never flips', () => {
    const createdAt = '2026-01-01T00:00:00.000Z';

    expect(
      sortFlatViewSortsInCreationOrder([
        viewSort('b', createdAt),
        viewSort('a', createdAt),
      ]).map(({ id }) => id),
    ).toEqual(['a', 'b']);
  });
});
