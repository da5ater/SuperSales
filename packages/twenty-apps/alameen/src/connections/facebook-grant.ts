import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

type Env = Readonly<Record<string, string | undefined>>;
const prefix = 'fb-v1:';

export const trialOrigin = (env: Env) => {
  const origin = env.TEST_CONNECTION_ORIGIN;
  return origin && /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) && origin === env.FB_GRAPH_URL ? origin : null;
};

const key = (env: Env, purpose: string) => {
  if (!env.FB_COMMENTS_APP_SECRET || !env.APPLICATION_ID) throw new Error('Missing Facebook setup');
  return createHmac('sha256', env.FB_COMMENTS_APP_SECRET)
    .update(JSON.stringify([purpose, env.APPLICATION_ID, env.FB_COMMENTS_APP_ID, env.FB_PAGE_ID, env.FB_GRAPH_URL || '',
      env.TEST_CONNECTION_ORIGIN || '', env.FB_COMMENTS_REDIRECT_URI])).digest();
};

export const seal = (env: Env, purpose: string, value: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(env, purpose), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
};

export const unseal = (env: Env, purpose: string, value: string) => {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key(env, purpose), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
};

export const pageGrant = (env: Env, token: string) => prefix + seal(env, 'grant', token);

export const pageUser = (env: Env) => {
  const stored = env.FB_COMMENTS_USER_TOKEN?.trim();
  if (!stored?.startsWith(prefix)) {
    if (/^trial-[a-f0-9]{32}$/.test(stored ?? '')) return trialOrigin(env) ? stored : undefined;
    return env.TEST_CONNECTION_ORIGIN ? undefined : stored;
  }
  try {
    return unseal(env, 'grant', stored.slice(prefix.length));
  } catch {
    return undefined;
  }
};

export const mayReplaceLocalGrant = (env: Env) => {
  const stored = env.FB_COMMENTS_USER_TOKEN;
  return !stored || (stored.startsWith(prefix) && !!pageUser(env));
};
