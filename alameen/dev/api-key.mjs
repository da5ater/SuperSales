#!/usr/bin/env node
// Prints a dev API-key JWT for a workspace, signed the way Twenty signs legacy (HS256) tokens:
// key = sha256(APP_SECRET + workspaceId + 'API_KEY'). The jti must be an apiKey row of that workspace.
// Usage: api-key.mjs <workspaceId> <apiKeyId>. Dev only: reads APP_SECRET from alameen/dev/.env, or from
// ALAMEEN_ENV_FILE when ALAMEEN_BACKEND=native (the desktop shell, see lib.sh).
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [workspaceId, apiKeyId] = process.argv.slice(2);
if (!workspaceId || !apiKeyId) {
  console.error('usage: api-key.mjs <workspaceId> <apiKeyId>');
  process.exit(2);
}
const envFile = process.env.ALAMEEN_BACKEND === 'native' ? process.env.ALAMEEN_ENV_FILE : join(dirname(fileURLToPath(import.meta.url)), '.env');
const env = readFileSync(envFile, 'utf8');
const appSecret = env.match(/^APP_SECRET=(.*)$/m)?.[1];
if (!appSecret) throw new Error(`APP_SECRET missing from ${envFile}`);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: workspaceId, type: 'API_KEY', workspaceId, iat: now, exp: now + 3600, jti: apiKeyId })}`;
const key = createHash('sha256').update(`${appSecret}${workspaceId}API_KEY`).digest('hex');
console.log(`${body}.${createHmac('sha256', key).update(body).digest('base64url')}`);
