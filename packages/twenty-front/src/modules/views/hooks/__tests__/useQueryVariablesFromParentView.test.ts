import { renderHook } from '@testing-library/react';
import { type EnrichedObjectMetadataItem } from '@/object-metadata/types/EnrichedObjectMetadataItem';
import { useQueryVariablesFromParentView } from '@/views/hooks/useQueryVariablesFromParentView';

jest.mock('@/object-metadata/hooks/useObjectMetadataItems', () => ({
  useObjectMetadataItems: () => ({ objectMetadataItems: [] }),
}));
jest.mock(
  '@/object-record/record-filter/hooks/useFilterValueDependencies',
  () => ({
    useFilterValueDependencies: () => ({ filterValueDependencies: {} }),
  }),
);
jest.mock('@/ui/utilities/state/jotai/hooks/useAtomStateValue', () => ({
  useAtomStateValue: () => [{ id: 'media-kind', name: 'kind', type: 'SELECT' }],
}));
jest.mock(
  '@/ui/utilities/state/jotai/hooks/useAtomComponentStateValue',
  () => ({
    useAtomComponentStateValue: () => ({
      parentViewObjectNameSingular: 'media',
      parentViewFilters: [
        {
          fieldMetadataId: 'media-kind',
          type: 'SELECT',
          operand: 'IS',
          value: '["VIDEO"]',
        },
      ],
    }),
  }),
);

it('keeps the Videos kind filter on Media and out of Listing pagination', () => {
  const { result, rerender } = renderHook(
    (nameSingular: string) =>
      useQueryVariablesFromParentView({
        objectMetadataItem: {
          nameSingular,
          fields: [] as EnrichedObjectMetadataItem['fields'],
        } as EnrichedObjectMetadataItem,
      }),
    { initialProps: 'media' },
  );
  expect(result.current.filter).toEqual({ kind: { in: ['VIDEO'] } });
  rerender('listing');
  expect(result.current.filter).toEqual({});
});
