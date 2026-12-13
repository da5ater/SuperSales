import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appUid } from './app-id.mjs';

// The ids the app's manifest snapshot holds (src/__tests__/__snapshots__/manifest.spec.ts.snap).
test('gives the same ids as uid() in the app', () => {
  assert.equal(appUid('role.default'), '4ee9774e-f34b-500d-ae04-2547bd6da51f');
  assert.equal(appUid('role.salesperson'), '9d69fbe5-f006-58d8-b251-4afc4c38fda2');
  assert.equal(appUid('role.partner'), '34ef5b66-9264-5524-9939-84a79b0d4d7e');
});
