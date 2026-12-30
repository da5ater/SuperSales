import { FIND_MINIMAL_METADATA } from '@/metadata-store/graphql/queries/findMinimalMetadata';
import {
  ALL_METADATA_ENTITY_KEYS,
  metadataStoreState,
  type MetadataEntityKey,
} from '@/metadata-store/states/metadataStoreState';
import { type FindMinimalMetadataQuery } from '@/metadata-store/types/MinimalMetadata';
import { mapAllMetadataNameToEntityKey } from '@/metadata-store/utils/mapAllMetadataNameToEntityKey';
import { useApolloClient } from '@apollo/client/react';
import { useStore } from 'jotai';
import { useCallback } from 'react';
import { isDefined } from 'twenty-shared/utils';

export const useLoadMinimalMetadata = () => {
  const client = useApolloClient();
  const store = useStore();

  const loadMinimalMetadata = useCallback(
    async (isCurrent: () => boolean) => {
      const result = await client.query<FindMinimalMetadataQuery>({
        query: FIND_MINIMAL_METADATA,
        fetchPolicy: 'no-cache',
        context: { queryDeduplication: false },
      });

      if (!isCurrent()) return null;
      if (!isDefined(result.data?.minimalMetadata)) {
        throw new Error('Missing metadata collection hashes');
      }

      const { collectionHashes } = result.data.minimalMetadata;

      const staleEntityKeys: MetadataEntityKey[] = [];

      const entityKeysWithServerHash = new Set<MetadataEntityKey>();

      if (isDefined(collectionHashes)) {
        for (const { collectionName, hash } of collectionHashes) {
          const entityKey = mapAllMetadataNameToEntityKey(collectionName);

          if (!isDefined(entityKey)) {
            continue;
          }

          entityKeysWithServerHash.add(entityKey);

          const entry = store.get(metadataStoreState.atomFamily(entityKey));

          if (
            entry.status !== 'up-to-date' ||
            entry.currentCollectionHash !== hash
          ) {
            staleEntityKeys.push(entityKey);
          }

          store.set(metadataStoreState.atomFamily(entityKey), (prev) => ({
            ...prev,
            draftCollectionHash: hash,
          }));
        }
      }

      for (const entityKey of ALL_METADATA_ENTITY_KEYS) {
        if (
          !entityKeysWithServerHash.has(entityKey) &&
          !staleEntityKeys.includes(entityKey)
        ) {
          staleEntityKeys.push(entityKey);
        }
      }

      return { staleEntityKeys };
    },
    [client, store],
  );

  return { loadMinimalMetadata };
};
