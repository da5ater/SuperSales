import {
  ALL_METADATA_ENTITY_KEYS,
  metadataStoreState,
  type MetadataEntityKey,
  type MetadataStoreItem,
} from '@/metadata-store/states/metadataStoreState';
import { type createStore } from 'jotai';

type Store = ReturnType<typeof createStore>;
type Snapshot = {
  scope: string;
  entries: Partial<Record<MetadataEntityKey, MetadataStoreItem>>;
};

const CACHE_KEY = 'metadataSnapshot:v1';

// One completed snapshot per tab. Never subscribe live atoms to another tab's writes.
export const restoreMetadataSession = (store: Store, scope: string) => {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;

    const snapshot: Snapshot = JSON.parse(raw);
    if (snapshot.scope !== scope) {
      sessionStorage.removeItem(CACHE_KEY);
      return;
    }

    for (const key of ALL_METADATA_ENTITY_KEYS) {
      const entry = snapshot.entries[key];
      if (entry?.status === 'up-to-date' && Array.isArray(entry.current)) {
        store.set(metadataStoreState.atomFamily(key), entry);
      }
    }
  } catch {
    // Storage may be unavailable in an embedded browser. Fetch missing groups.
  }
};

export const saveMetadataSession = (store: Store, scope: string) => {
  const snapshot: Snapshot = { scope, entries: {} };
  for (const key of ALL_METADATA_ENTITY_KEYS) {
    const entry = store.get(metadataStoreState.atomFamily(key));
    if (entry.status === 'up-to-date' && entry.currentCollectionHash) {
      snapshot.entries[key] = entry;
    }
  }

  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // A full storage quota must not prevent using the in-memory store.
  }
};
