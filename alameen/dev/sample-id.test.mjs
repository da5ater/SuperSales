import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleId } from './sample-id.mjs';

test('the same feature and row always give the same id', () => {
  assert.equal(sampleId('nurture', 'quietOwner'), sampleId('nurture', 'quietOwner'));
  assert.match(sampleId('nurture', 'quietOwner'), /^a1a00000-0000-4000-9000-[0-9a-f]{12}$/);
});

test('different features or rows give different ids, apart from the numbered ones', () => {
  const ids = [sampleId('nurture', 'quietOwner'), sampleId('nurture', 'loudOwner'), sampleId('payments', 'quietOwner')];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.doesNotMatch(id, /-8000-/);
});

test('a malformed key is refused', () => {
  assert.throws(() => sampleId('Nurture', 'quietOwner'), /kebab-case/);
  assert.throws(() => sampleId('nurture', ''), /kebab-case/);
});
