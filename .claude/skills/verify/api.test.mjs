// node --test .claude/skills/verify/api.test.mjs: the helpers in api.mjs against a faked Twenty, no stack needed.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { differences, untilServer, workspaceApi } from './api.mjs';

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

test('differences lists only the wanted fields that differ, nested, and reads a numeric string as its number', () => {
  const got = { soldPrice: { amountMicros: '2000000000000', currencyCode: 'EGP' }, propertyId: null, name: 'x', extra: 1 };
  assert.deepEqual(differences(got, { soldPrice: { amountMicros: 2_000_000_000_000 }, name: 'x' }), []);
  assert.deepEqual(differences(got, { soldPrice: { amountMicros: 1 }, propertyId: 'p' }), [
    'soldPrice.amountMicros is "2000000000000", expected 1',
    'propertyId is null, expected "p"',
  ]);
  assert.deepEqual(differences(null, { id: 'a' }), ['the record is null, expected {"id":"a"}']);
  assert.deepEqual(differences({ tags: ['B', 'A'] }, { tags: ['A', 'B'] }), ['tags is ["B","A"], expected ["A","B"]']);
  assert.deepEqual(differences({ amount: '' }, { amount: 0 }), ['amount is "", expected 0']);
});

test('untilServer returns the first read that matches, and fails after its time with what still differs', async () => {
  const reads = [{ stage: null }, { stage: null }, { stage: 'QUALIFIED' }];
  let n = 0;
  const saved = await untilServer('the stage', async () => reads[Math.min(n++, reads.length - 1)], { stage: 'QUALIFIED' });
  assert.deepEqual(saved, { stage: 'QUALIFIED' });
  assert.equal(n, 3);

  await assert.rejects(untilServer('the stage', async () => ({ stage: 'STARTED' }), { stage: 'QUALIFIED' }, { seconds: 0.3 }),
    /waited 0.3s for the stage: stage is "STARTED", expected "QUALIFIED"/);
  await assert.rejects(untilServer('a match', async () => ({ fit: 'NEAR' }), (m) => m.fit === 'EXACT', { seconds: 0.1 }),
    /waited 0.1s for a match: last saw \{"fit":"NEAR"\}/);
});

test('untilSaved reads the record by id or by filter until it holds the saved value', async () => {
  const queries = [];
  let writes = 0;
  globalThis.fetch = async (_url, { body }) => {
    const { query } = JSON.parse(body);
    queries.push(query);
    writes++;
    const node = { brokerStatus: writes < 2 ? null : 'BROKER' };
    return { json: async () => ({ data: { people: { edges: [{ node }] } } }) };
  };
  const { untilSaved } = workspaceApi({ SERVER: 'http://twenty', DEV: fakeDev() });
  const id = 'a1a00000-0000-4000-8000-000001000001';

  assert.deepEqual(await untilSaved('people', id, 'brokerStatus', { brokerStatus: 'BROKER' }), { brokerStatus: 'BROKER' });
  assert.match(queries[0], new RegExp(`people\\(filter: \\{ id: \\{ eq: "${id}" \\} \\}, first: 1\\) \\{ edges \\{ node \\{ brokerStatus`));
  await untilSaved('people', '{ name: { lastName: { eq: "x" } } }', 'brokerStatus', { brokerStatus: 'BROKER' });
  assert.match(queries.at(-1), /people\(filter: \{ name: \{ lastName: \{ eq: "x" \} \} \}, first: 1\)/);
});
