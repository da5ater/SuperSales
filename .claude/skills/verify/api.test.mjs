// node --test .claude/skills/verify/api.test.mjs: the helpers in api.mjs against a faked Twenty, no stack needed.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { workspaceApi } from './api.mjs';

// A dev folder whose workspace-id.sh and workspace-key.sh print fixed values.
const fakeDev = () => {
  const dev = mkdtempSync(join(tmpdir(), 'verify-api-'));
  for (const script of ['workspace-id.sh', 'workspace-key.sh']) {
    writeFileSync(join(dev, script), '#!/bin/sh\necho fake\n');
    chmodSync(join(dev, script), 0o755);
  }
  return dev;
};

// A Twenty holding `events` ({ id, subjectId, personId, listingId, propertyId }); a read returns at most 200 live
// events about the ids its filter names, and a delete trashes the listed ids.
const fakeTwenty = (events) => {
  const trashed = new Set();
  globalThis.fetch = async (_url, { body }) => {
    const { query } = JSON.parse(body);
    if (query.startsWith('mutation')) {
      for (const id of JSON.parse(/in: (\[[^\]]*\])/.exec(query)[1])) trashed.add(id);
      return { json: async () => ({ data: { deleteOpsEvents: [] } }) };
    }
    const about = (field) => JSON.parse(new RegExp(`${field}: \\{ in: (\\[[^\\]]*\\]) \\}`).exec(query)?.[1] ?? '[]');
    const fields = ['subjectId', 'personId', 'listingId', 'propertyId'];
    const found = events.filter((e) => !trashed.has(e.id) && fields.some((f) => about(f).includes(e[f]))).slice(0, 200);
    return { json: async () => ({ data: { opsEvents: { edges: found.map((e) => ({ node: { id: e.id } })) } } }) };
  };
  return trashed;
};

test('removeEventsAbout trashes every event about the probes, past one page, and no other', async () => {
  const events = [
    ...Array.from({ length: 250 }, (_, i) => ({ id: `match-${i}`, subjectId: `m${i}`, personId: 'sample', listingId: 'probe-listing' })),
    { id: 'person', subjectId: 'probe-person', personId: 'probe-person' },
    { id: 'property', subjectId: 'l9', propertyId: 'probe-property' },
    { id: 'other', subjectId: 'sample', personId: 'sample' },
  ];
  const trashed = fakeTwenty(events);
  const { removeEventsAbout } = workspaceApi({ SERVER: 'http://twenty', DEV: fakeDev() });

  await removeEventsAbout(['probe-person', 'probe-listing', 'probe-property', null]);

  assert.equal(trashed.size, 252);
  assert.equal(trashed.has('other'), false);
});

test('removeEventsAbout asks nothing when there are no probe ids', async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    throw new Error('no request expected');
  };
  const { removeEventsAbout } = workspaceApi({ SERVER: 'http://twenty', DEV: fakeDev() });

  await removeEventsAbout([null, undefined]);

  assert.equal(requests, 0);
});
