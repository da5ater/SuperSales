// GraphQL and metadata calls as a workspace, through a dev API key (alameen/dev/workspace-key.sh makes one
// if needed), and running one of the app's jobs now the way its cron would.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

// The dev workspaces (alameen/dev/accounts.json): ours, عقارات الأمين, and the hidden test workspace the
// boundary step reads. Their ids differ per database, so calls name them and the ids are read on first use.
export const OURS = 'ours';
export const TEST = 'test';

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
      headers: { Authorization: `Bearer ${tokenOf(workspace)}`, 'Content-Type': 'application/json' },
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
  // POSTs to one of the app's HTTP routes (/s/<path>) in our workspace, as the key; returns the JSON answer.
  const route = async (path, body = {}) => {
    const res = await fetch(`${SERVER}/s${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenOf(OURS)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`POST /s${path} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  // Every key in the queue, not only the top 50 the page shows: absent here is absent.
  const queueKeys = async () => (await route('/decisions', { limit: 100_000 })).items.map((item) => item.key);
  return { graphql, metadata, runJob, removeEventsAbout, route, queueKeys };
};
