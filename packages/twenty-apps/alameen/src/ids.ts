import { v5 } from 'uuid';

export const APPLICATION_UNIVERSAL_IDENTIFIER =
  '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

// Every other universalIdentifier is derived from a stable key under the app's id, so the
// same key always yields the same id. A universalIdentifier is an entity's identity across
// versions: changing a key deletes the entity (and a field's data) and creates a new one.
// src/__tests__/manifest.spec.ts snapshots every id to make that change visible in review.
export const uid = (key: string): string =>
  v5(key, APPLICATION_UNIVERSAL_IDENTIFIER);
