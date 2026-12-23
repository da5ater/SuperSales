import assert from 'node:assert/strict';
import { test } from 'node:test';

import { confirmsPrivateComments } from './connections.mjs';

test('only an explicit denial or a successful empty result proves comment privacy', () => {
  const denied = { extensions: { subCode: 'PERMISSION_DENIED' } };
  const failure = { extensions: { code: 'INTERNAL_SERVER_ERROR' } };
  const empty = { pageComments: { edges: [] } };
  assert.equal(confirmsPrivateComments({ errors: [denied] }), true);
  assert.equal(confirmsPrivateComments({ data: empty }), true);
  assert.equal(confirmsPrivateComments({ errors: [failure] }), false);
  assert.equal(confirmsPrivateComments({ errors: [denied, failure] }), false);
  assert.equal(confirmsPrivateComments({ data: empty, errors: [failure] }), false);
  assert.equal(confirmsPrivateComments({ data: { pageComments: {} } }), false);
  assert.equal(confirmsPrivateComments({ data: { pageComments: { edges: [{}] } }, errors: [denied] }), false);
});
