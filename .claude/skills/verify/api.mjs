// GraphQL and metadata calls as a workspace, through a dev API key (alameen/dev/workspace-key.sh makes one
// if needed), and running one of the app's jobs now the way its cron would.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The dev workspaces (alameen/dev/accounts.json): ours, عقارات الأمين, and the hidden test workspace the
// boundary step reads. Their ids differ per database, so calls name them and the ids are read on first use.
export const OURS = 'ours';
export const TEST = 'test';

// Each field of `want` that `got` lacks, as "path is X, expected Y". An object in `want` compares only the keys it
// lists; a number also matches the numeric string Twenty returns for big numbers (amountMicros).
export const differences = (got, want, path = '') => {
  if (want !== null && typeof want === 'object' && !Array.isArray(want)) {
    if (got === null || typeof got !== 'object') return [`${path || 'the record'} is ${JSON.stringify(got) ?? 'missing'}, expected ${JSON.stringify(want)}`];
    return Object.entries(want).flatMap(([key, value]) => differences(got[key], value, path ? `${path}.${key}` : key));
  }
  const same = typeof want === 'number' && typeof got === 'string' && got !== '' ? Number(got) === want : JSON.stringify(got) === JSON.stringify(want);
  return same ? [] : [`${path} is ${JSON.stringify(got) ?? 'missing'}, expected ${JSON.stringify(want)}`];
};

// Polls `read` until its result matches `want` (an object, compared as `differences` does, or a predicate), then
// returns that result; fails after `seconds` with each field that still differs. Every step that saves in the UI
// and then reloads, runs a job or reads the API waits here first: Twenty shows the value from its client store at
// once and writes it a moment later, so under load the next read raced the write (#136). Reads back off from
// 250 ms to 2 s: the dev API key gets 100 requests a minute.
export const untilServer = async (what, read, want, { seconds = 30 } = {}) => {
  const end = Date.now() + seconds * 1000;
  for (let pause = 250; ; pause = Math.min(pause * 2, 2000)) {
    const got = await read();
    const wrong = typeof want === 'function' ? (want(got) ? [] : [`last saw ${JSON.stringify(got)}`]) : differences(got, want);
    if (!wrong.length) return got;
    if (Date.now() >= end) throw new Error(`waited ${seconds}s for ${what}: ${wrong.join('; ')}`);
    await new Promise((resolve) => setTimeout(resolve, Math.min(pause, Math.max(0, end - Date.now()))));
  }
};

export const workspaceApi = ({ SERVER, DEV }) => {
  const tokens = {};
  const tokenOf = (workspace) => {
    if (!tokens[workspace]) {
      const id = execFileSync(join(DEV, 'workspace-id.sh'), [workspace], { encoding: 'utf8' }).trim();
      tokens[workspace] = execFileSync(join(DEV, 'workspace-key.sh'), [id], { encoding: 'utf8' }).trim();
    }
    return tokens[workspace];
  };
  const call = async (workspace, endpoint, query, variables) => {
    const res = await fetch(`${SERVER}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenOf(workspace)}`, 'x-locale': 'ar-SA', 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    const body = await res.json();
    // A dev API key gets 100 requests a minute: wait the limit out rather than fail a step on it.
    if (body.errors?.some((e) => e.message.startsWith('Limit reached'))) {
      console.log('     (dev API key rate limit: waiting a minute)');
      await new Promise((resolve) => setTimeout(resolve, 61_000));
      return call(workspace, endpoint, query, variables);
    }
    if (body.errors?.length) throw new Error(`${endpoint} as ${workspace}: ${body.errors.map((e) => e.message).join(' | ')}`);
    return body.data;
  };
  const graphql = (workspaceId, query, variables) => call(workspaceId, 'graphql', query, variables);
  const metadata = (workspaceId, query, variables) => call(workspaceId, 'metadata', query, variables);
  // After a save made in the UI: waits until our workspace's `plural` record (an id, or a GraphQL filter literal
  // that finds one) reads `want` on the `fields` selection, and returns it.
  const untilSaved = (plural, where, fields, want, options) => {
    const filter = /^[0-9a-f-]{36}$/.test(where) ? `{ id: { eq: "${where}" } }` : where;
    const read = async () => (await graphql(OURS, `{ ${plural}(filter: ${filter}, first: 1) { edges { node { ${fields} } } } }`))[plural].edges[0]?.node ?? null;
    return untilServer(`the server to save ${plural} ${where}`, read, want, options);
  };
  // Runs one of the app's logic functions now, in our workspace; returns the function's own summary.
  // The functions' ids are read once per run: every request counts against the key's 100 a minute.
  let functions = null;
  const runJob = async (name, payload = {}) => {
    functions ??= (await metadata(OURS, '{ findManyLogicFunctions { id name } }')).findManyLogicFunctions;
    const fn = functions.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name} in our workspace: is the app installed?`);
    const { executeOneLogicFunction: result } = await metadata(
      OURS,
      'mutation($input: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $input) { data status error } }',
      { input: { id: fn.id, payload } },
    );
    if (result.status !== 'SUCCESS') throw new Error(`${name} ended ${result.status}: ${result.error?.errorMessage}`);
    console.log(`     ${name}: ${JSON.stringify(result.data)}`);
    return result.data;
  };
  // Soft-deletes our workspace's events about any of `ids` (as subject, person, listing or property), so a
  // probe's events leave الأحداث with it. A probe's create and edits fire events (B17) that outlive the probe.
  // Safe to run twice; one read and one delete per 200 events.
  const removeEventsAbout = async (ids) => {
    const about = JSON.stringify([...new Set(ids.filter(Boolean))]);
    if (about === '[]') return;
    const filter = `{ or: [${['subjectId', 'personId', 'listingId', 'propertyId'].map((field) => `{ ${field}: { in: ${about} } }`).join(', ')}] }`;
    for (;;) {
      const { opsEvents } = await graphql(OURS, `{ opsEvents(filter: ${filter}, first: 200) { edges { node { id } } } }`);
      const found = opsEvents.edges.map((e) => e.node.id);
      if (found.length) await graphql(OURS, `mutation { deleteOpsEvents(filter: { id: { in: ${JSON.stringify(found)} } }) { id } }`);
      if (found.length < 200) return;
    }
  };
  // A member's own access token (alameen/dev/accounts.json `ours.<account>`), signed in the way the sign-in page
  // does, once per run.
  const signedIn = {};
  const signIn = async (account) => {
    if (signedIn[account]) return signedIn[account];
    const { email, password } = JSON.parse(readFileSync(join(DEV, 'accounts.json'), 'utf8')).ours[account];
    const env = Object.fromEntries(readFileSync(join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
    const origin = `http://localhost:${env.FRONT_PORT}`;
    const auth = async (query, variables) => {
      const body = await (await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) })).json();
      if (body.errors?.length) throw new Error(`sign-in as ${email}: ${body.errors.map((e) => e.message).join(' | ')}`);
      return body.data;
    };
    const { getLoginTokenFromCredentials } = await auth(
      'mutation($e: String!, $p: String!, $o: String!) { getLoginTokenFromCredentials(email: $e, password: $p, origin: $o) { loginToken { token } } }',
      { e: email, p: password, o: origin },
    );
    const { getAuthTokensFromLoginToken } = await auth(
      'mutation($t: String!, $o: String!) { getAuthTokensFromLoginToken(loginToken: $t, origin: $o) { tokens { accessOrWorkspaceAgnosticToken { token } } } }',
      { t: getLoginTokenFromCredentials.loginToken.token, o: origin },
    );
    signedIn[account] = getAuthTokensFromLoginToken.tokens.accessOrWorkspaceAgnosticToken.token;
    return signedIn[account];
  };
  // POSTs to one of the app's HTTP routes (/s/<path>) in our workspace, as a signed-in member (the verify login, an
  // Admin, unless `account` names another); returns the JSON answer. Not as the key: a route answers only what the
  // caller's role may read (#82), and an API key is no member, so it gets nothing.
  const route = async (path, body = {}, account = 'verify') => {
    const post = async () => fetch(`${SERVER}/s${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await signIn(account)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let res = await post();
    // An access token lasts 30 minutes and a full pass can run longer: sign in again once.
    if (res.status === 401) {
      delete signedIn[account];
      res = await post();
    }
    if (!res.ok) throw new Error(`POST /s${path} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  // Every key in the queue, not only the top 50 the page shows: absent here is absent.
  const queueKeys = async () => (await route('/decisions', { limit: 100_000 })).items.map((item) => item.key);
  return { graphql, metadata, untilSaved, runJob, removeEventsAbout, route, queueKeys, signIn };
};
