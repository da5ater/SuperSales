import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { compareVersions, nextDevVersion, pickVersion } from './app-version.mjs';

test('a release outranks its own dev versions and dev numbers compare as numbers', () => {
  assert.equal(compareVersions('0.19.13', '0.19.13-dev.9'), 1);
  assert.equal(compareVersions('0.19.13-dev.10', '0.19.13-dev.9'), 1);
  assert.equal(compareVersions('0.19.13-dev.1', '0.19.12'), 1);
  assert.equal(compareVersions('0.20.0', '0.19.13-dev.4'), 1);
  assert.equal(compareVersions('0.19.12', '0.19.12'), 0);
});

test('the next dev version is above the published one and below the next release', () => {
  assert.equal(nextDevVersion('0.19.12'), '0.19.13-dev.1');
  assert.equal(nextDevVersion('0.19.13-dev.4'), '0.19.13-dev.5');
  assert.equal(compareVersions(nextDevVersion('0.19.12'), '0.19.13'), -1);
});

test('a fresh stack or a release bump publishes the package.json version', () => {
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '', publishedBuild: 'unknown', derive: true }), { version: '0.19.12', publish: true });
  assert.deepEqual(pickVersion({ base: '0.19.13', published: '0.19.13-dev.3', publishedBuild: 'changed', derive: true }), { version: '0.19.13', publish: true });
  assert.deepEqual(pickVersion({ base: '0.20.0', published: '0.19.12', publishedBuild: 'same', derive: false }), { version: '0.20.0', publish: true });
});

test('an unchanged app keeps the version it was published under', () => {
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.12', publishedBuild: 'same', derive: true }), { version: '0.19.12', publish: false });
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.13-dev.2', publishedBuild: 'same', derive: true }), { version: '0.19.13-dev.2', publish: false });
});

test('a dev stack derives the next dev version when the app changed or its record is gone', () => {
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.12', publishedBuild: 'changed', derive: true }), { version: '0.19.13-dev.1', publish: true });
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.13-dev.2', publishedBuild: 'changed', derive: true }), { version: '0.19.13-dev.3', publish: true });
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.13-dev.2', publishedBuild: 'unknown', derive: true }), { version: '0.19.13-dev.3', publish: true });
  // A branch whose package.json is behind what another branch published on the same stack still moves up.
  assert.deepEqual(pickVersion({ base: '0.19.11', published: '0.19.12', publishedBuild: 'changed', derive: true }), { version: '0.19.13-dev.1', publish: true });
});

test('the box and the desktop shell keep the strict rule', () => {
  assert.throws(() => pickVersion({ base: '0.19.12', published: '0.19.12', publishedBuild: 'changed', derive: false }), /bump "version"/);
  assert.throws(() => pickVersion({ base: '0.19.11', published: '0.19.12', publishedBuild: 'same', derive: false }), /versions only go up/);
  assert.deepEqual(pickVersion({ base: '0.19.12', published: '0.19.12', publishedBuild: 'unknown', derive: false }), { version: '0.19.12', publish: false });
});

test('package.json never carries a dev version', () => {
  assert.throws(() => pickVersion({ base: '0.19.13-dev.1', published: '', publishedBuild: 'unknown', derive: true }), /released versions only/);
  assert.throws(() => pickVersion({ base: '0.19', published: '', publishedBuild: 'unknown', derive: true }), /not x\.y\.z/);
});

test('the command line prints the version and whether to publish', () => {
  const script = fileURLToPath(new URL('./app-version.mjs', import.meta.url));
  assert.equal(execFileSync('node', [script, '0.19.12', '0.19.12', 'changed', 'derive'], { encoding: 'utf8' }), '0.19.13-dev.1 publish\n');
  assert.equal(execFileSync('node', [script, '0.19.12', '', 'unknown', 'strict'], { encoding: 'utf8' }), '0.19.12 publish\n');
});
