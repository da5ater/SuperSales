import { EXPIRING_DAYS } from 'src/connections/connections';
import { pageFeed, READ, REPLY } from 'src/connections/page-feed';
import { type createApi } from 'src/jobs/api';
import { userWorkspaceIdOfToken } from 'src/roles/viewer';

type Env = Readonly<Record<string, string | undefined>>;
export type Account = 'page' | 'vivia';
export type Health = { account: Account; warning: string | null; lastAlive: string | null };
export type Result = { done?: boolean; message?: string; url?: string; challenge?: string; health?: Health[] };

export const trialOrigin = (env: Env) => {
  const origin = env.TEST_CONNECTION_ORIGIN;
  return origin && /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) && origin === env.FB_GRAPH_URL ? origin : null;
};

const key = (account: Account) => account === 'page' ? 'FB_COMMENTS_USER_TOKEN' : 'VIVIA_TEST_SESSION';
const valid = (token: unknown): token is string => typeof token === 'string' && /^trial-[a-f0-9]{32}$/.test(token);
const identity = (env: Env) => ({ app: env.FB_COMMENTS_APP_ID, page: env.FB_PAGE_ID, application: env.APPLICATION_ID });

export const trialRequest = async (env: Env, path: string, data: object, token?: string) => {
  const origin = trialOrigin(env);
  if (!origin || (token !== undefined && !valid(token))) throw new Error('Trial disabled');
  const response = await fetch(origin + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ ...data, ...identity(env) }),
  });
  if (!response.ok) throw new Error('Trial unavailable');
  return await response.json() as Record<string, unknown>;
};

export const trialHealth = async (env: Env, now = new Date()): Promise<Health[]> => {
  if (!trialOrigin(env)) return [];
  return Promise.all((['page', 'vivia'] as const).map(async (account) => {
    const token = env[key(account)];
    const result: Health = { account, warning: 'سجّل الدخول من الاتصالات', lastAlive: null };
    if (!valid(token)) return result;
    try {
      const status = await trialRequest(env, '/trial/health', { account }, token);
      if (typeof status.lastAlive === 'string' && Number.isFinite(Date.parse(status.lastAlive))) result.lastAlive = new Date(status.lastAlive).toISOString();
      if (status.active !== true || typeof status.expires !== 'number' || status.expires <= +now) return result;
      if (account === 'page') {
        const feed = await pageFeed(env);
        if (status.appFeed !== true || feed.state !== 'subscribed' || feed.replyMissing.length) return { ...result, warning: 'راجع صلاحيات الصفحة واشتراك التعليقات من الاتصالات' };
      }
      result.warning = status.expires <= +now + EXPIRING_DAYS * 86400000 ? 'الجلسة قربت تنتهي، جدّدها من الاتصالات' : null;
    } catch {
      result.warning = 'تعذّر الفحص، اتأكد تاني من الاتصالات';
    }
    return result;
  }));
};

export const sessionAction = async (api: Pick<ReturnType<typeof createApi>, 'metadata'>, env: Env, body: Record<string, unknown>): Promise<Result> => {
  const origin = trialOrigin(env);
  const caller = userWorkspaceIdOfToken(env.TWENTY_APP_ACCESS_TOKEN);
  const { account, action, challenge } = body;
  if (!origin || !caller || !env.APPLICATION_ID) return {};
  if (action === 'health') return { health: await trialHealth(env) };
  if (account !== 'page' && account !== 'vivia') return {};
  const scope = { caller, account, scopes: account === 'page' ? [...READ, REPLY] : [] };
  const current = env[key(account)];
  if (current && !valid(current)) return { message: 'مش هنغيّر بيانات حساب حقيقي في التجربة' };
  if (action === 'start') {
    const answer = await trialRequest(env, '/trial/start', scope);
    if (typeof answer.challenge !== 'string' || !/^[a-f0-9]{32}$/.test(answer.challenge)) return {};
    return { url: origin + '/trial/consent/' + answer.challenge, challenge: answer.challenge };
  }
  let value = '';
  if (action === 'finish' && typeof challenge === 'string' && /^[a-f0-9]{32}$/.test(challenge)) {
    const answer = await trialRequest(env, '/trial/exchange', { ...scope, challenge });
    if (!valid(answer.session)) return { message: 'وافق في نافذة التجربة أو ابدأ من جديد' };
    value = answer.session;
    if (account === 'page') {
      const feed = await pageFeed({ ...env, FB_COMMENTS_USER_TOKEN: value });
      if (answer.appFeed !== true || feed.state !== 'subscribed' && feed.state !== 'available' || feed.replyMissing.length) return { message: 'راجع صلاحيات الصفحة واشتراك التطبيق' };
    }
  } else if (action !== 'revoke') return {};
  if (current && current !== value && (await trialRequest(env, '/trial/revoke', scope, current)).revoked !== true) throw new Error('Revocation failed');
  await api.metadata('mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }',
    { k: key(account), v: value, a: env.APPLICATION_ID });
  return { done: true, message: value ? 'تم الدخول التجريبي. اتأكد تاني وراجع الاشتراك.' : 'اتلغت الجلسة' };
};
