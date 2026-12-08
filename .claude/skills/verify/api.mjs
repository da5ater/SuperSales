// GraphQL and metadata calls as a workspace, through a dev API key (alameen/dev/workspace-key.sh makes one
// if needed), and running one of the app's jobs now the way its cron would.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const APPLE = '20202020-1c25-4d02-bf25-6aeccf7ea419';
export const YCOMBINATOR = '3b8e6458-5fc1-4e63-8563-008ccddaa6db';

export const workspaceApi = ({ SERVER, DEV }) => {
  const tokens = {};
  const call = async (workspaceId, endpoint, query, variables) => {
    tokens[workspaceId] ??= execFileSync(join(DEV, 'workspace-key.sh'), [workspaceId], { encoding: 'utf8' }).trim();
    const res = await fetch(`${SERVER}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens[workspaceId]}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    const body = await res.json();
    if (body.errors?.length) throw new Error(`${endpoint} as ${workspaceId}: ${body.errors.map((e) => e.message).join(' | ')}`);
    return body.data;
  };
  const graphql = (workspaceId, query, variables) => call(workspaceId, 'graphql', query, variables);
  const metadata = (workspaceId, query, variables) => call(workspaceId, 'metadata', query, variables);
  // Runs one of the app's logic functions now, as Apple; returns the function's own summary.
  const runJob = async (name, payload = {}) => {
    const fn = (await metadata(APPLE, '{ findManyLogicFunctions { id name } }')).findManyLogicFunctions.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name} in Apple: is the app installed?`);
    const { executeOneLogicFunction: result } = await metadata(
      APPLE,
      'mutation($input: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $input) { data status error } }',
      { input: { id: fn.id, payload } },
    );
    if (result.status !== 'SUCCESS') throw new Error(`${name} ended ${result.status}: ${result.error?.errorMessage}`);
    console.log(`     ${name}: ${JSON.stringify(result.data)}`);
    return result.data;
  };
  return { graphql, metadata, runJob };
};
