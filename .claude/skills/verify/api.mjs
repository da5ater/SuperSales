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
  const call = async (workspace, endpoint, query, variables) => {
    if (!tokens[workspace]) {
      const id = execFileSync(join(DEV, 'workspace-id.sh'), [workspace], { encoding: 'utf8' }).trim();
      tokens[workspace] = execFileSync(join(DEV, 'workspace-key.sh'), [id], { encoding: 'utf8' }).trim();
    }
    const res = await fetch(`${SERVER}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens[workspace]}`, 'Content-Type': 'application/json' },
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
  return { graphql, metadata, runJob };
};
