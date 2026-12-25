import { mayReplaceLocalGrant, pageGrant, seal, trialOrigin, unseal } from 'src/connections/facebook-grant';
import { pageFeed, pagePermissions, READ, REPLY } from 'src/connections/page-feed';
import { uid } from 'src/ids';
import { type createApi } from 'src/jobs/api';
import { GRAPH_VERSION } from 'src/posts/facebook';
import { userWorkspaceIdOfToken } from 'src/roles/viewer';

type Env = Readonly<Record<string, string | undefined>>;
type Api = Pick<ReturnType<typeof createApi>, 'readWhereIn' | 'createMany' | 'updateByValue' | 'metadata'>;
type Row = { id: string; sealedConsent: string };
type Page = { id: string; name: string };
type Pending = { expires: number } & (
  | { step: 'waiting'; locale?: string }
  | { step: 'returned'; code: string }
  | { step: 'select'; token: string; page: Page }
);
export type FacebookSetup = { mode: 'official' | 'local'; pageId: string } | { mode: 'missing'; message: string };
export type FacebookResult = { message: string } | { url: string; challenge: string } | { pages: Page[] } | { done: true; pageId?: string };

const restart = { message: 'طلب الدخول اتلغى أو انتهى. ابدأ من جديد.' };
const numeric = /^[1-9]\d{0,39}$/;

const validRedirect = (uri: string, local: boolean) => {
  if (!URL.canParse(uri)) return false;
  const { protocol, origin, hostname, port } = new URL(uri);
  if (uri !== origin + '/s/facebook-return') return false;
  return local
    ? protocol === 'http:' && !!port && ['localhost', '127.0.0.1'].includes(hostname)
    : protocol === 'https:';
};

const setup = (env: Env): FacebookSetup => {
  const local = trialOrigin(env);
  const pageId = env.FB_PAGE_ID ?? '';
  const missing = [
    !numeric.test(pageId) && 'FB_PAGE_ID',
    !numeric.test(env.FB_COMMENTS_APP_ID ?? '') && 'FB_COMMENTS_APP_ID',
    !env.FB_COMMENTS_APP_SECRET?.trim() && 'FB_COMMENTS_APP_SECRET',
    !validRedirect(env.FB_COMMENTS_REDIRECT_URI ?? '', !!local) && 'FB_COMMENTS_REDIRECT_URI',
    !local && (env.FB_GRAPH_URL || env.TEST_CONNECTION_ORIGIN) && 'FB_GRAPH_URL / TEST_CONNECTION_ORIGIN',
  ].filter(Boolean);
  if (missing.length) return { mode: 'missing', message: 'خلي المسؤول يراجع إعدادات عقارات الأمين في التطبيقات: ' + missing.join('، ') };
  if (local && !mayReplaceLocalGrant(env)) {
    return { mode: 'missing', message: 'التجربة المحلية مش هتغيّر اتصال الصفحة الحالي. استخدم مساحة عمل منفصلة للتجربة.' };
  }
  return { mode: local ? 'local' : 'official', pageId };
};

const read = async (api: Api, id: string) =>
  (await api.readWhereIn<Row>('facebookConsents', 'id sealedConsent', 'id', [id]))[0];

const replace = async (api: Api, previous: Row, value: string) =>
  await api.updateByValue('FacebookConsent', 'FacebookConsents', [{ id: previous.id, value }],
    (sealedConsent) => ({ sealedConsent }), 'sealedConsent: { eq: ' + JSON.stringify(previous.sealedConsent) + ' }') === 1;

const current = async (api: Api, env: Env, challenge: unknown, owner?: string) => {
  if (typeof challenge !== 'string' || !/^[\w-]{86}$/.test(challenge)) return;
  const id = unseal(env, 'state', challenge);
  if (owner && id !== owner) return;
  const row = await read(api, id);
  if (!row) return;
  if (row.sealedConsent === 'closed') return 'closed' as const;
  const pending: Pending = JSON.parse(unseal(env, challenge, row.sealedConsent));
  if (pending.expires <= Date.now()) {
    await replace(api, row, 'closed');
    return 'closed' as const;
  }
  const advance = (next?: Pending) => replace(api, row, next ? seal(env, challenge, JSON.stringify(next)) : 'closed');
  return { pending, advance };
};

export const facebookReturn = async (api: Api, env: Env, query: Record<string, unknown>) => {
  const consent = await current(api, env, query.state);
  if (!consent || consent === 'closed' || consent.pending.step !== 'waiting') return;
  const { code, error } = query;
  if (error !== undefined || typeof code !== 'string' || !code || code.length > 4096) {
    await consent.advance();
  } else {
    await consent.advance({ step: 'returned', code, expires: consent.pending.expires });
  }
  return consent.pending.locale;
};

const exchange = async (env: Env, code: string, pageId: string): Promise<{ token: string; page: Page } | { message: string } | undefined> => {
  const local = trialOrigin(env);
  const base = (local || 'https://graph.facebook.com') + '/' + GRAPH_VERSION;
  const request = async (path: string, options: RequestInit) => {
    const response = await fetch(base + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Facebook unavailable');
    const body = await response.json() as Record<string, unknown>;
    if (body.error) throw new Error('Facebook refused');
    return body;
  };
  const { access_token: token } = await request('/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env.FB_COMMENTS_APP_ID!, client_secret: local ? 'local-facebook-only' : env.FB_COMMENTS_APP_SECRET!,
      redirect_uri: env.FB_COMMENTS_REDIRECT_URI!, code, ...(local ? { application: env.APPLICATION_ID! } : {}) }),
  });
  if (typeof token !== 'string' || !token) return;
  const headers = { Authorization: 'Bearer ' + token };
  const { missing } = pagePermissions(await request('/me/permissions', { headers }));
  if (missing.length) return { message: `فعّل صلاحيات الصفحة ${pageId} من فيسبوك: ${missing.join('، ')}. ابدأ من جديد.` };
  const { data } = await request('/me/accounts?fields=id,name,tasks&limit=100', { headers });
  if (!Array.isArray(data)) return;
  const matches = data.filter((page) => page?.id === pageId);
  if (matches.length !== 1) return;
  const { name, tasks } = matches[0];
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(tasks) ||
    (!tasks.includes('MANAGE') && !tasks.includes('PROFILE_PLUS_FULL_CONTROL'))) return;
  return { token, page: { id: pageId, name } };
};

export const facebookAction = async (api: Api, env: Env, body: Record<string, unknown>): Promise<FacebookSetup | FacebookResult> => {
  const caller = userWorkspaceIdOfToken(env.TWENTY_APP_ACCESS_TOKEN);
  if (!caller || !env.APPLICATION_ID) return restart;
  const { action } = body;
  const settings = setup(env);
  if (action === 'facebook-setup' || settings.mode === 'missing') return settings;
  const { pageId } = settings;
  const id = uid('facebookConsent.' + caller);
  if (action === 'facebook-start') {
    if (body.mode !== settings.mode || body.pageId !== pageId) {
      return { message: 'إعدادات فيسبوك اتغيّرت. اضغط «اتأكد تاني» قبل تسجيل الدخول.' };
    }
    const challenge = seal(env, 'state', id);
    const sealedConsent = seal(env, challenge, JSON.stringify({ step: 'waiting', locale: body.locale === 'en' ? 'en' : 'ar-SA', expires: Date.now() + 600000 }));
    const previous = await read(api, id);
    if (previous) {
      if (!await replace(api, previous, sealedConsent)) return restart;
    } else {
      await api.createMany('FacebookConsent', 'FacebookConsents', [{ id, name: 'ربط صفحة المكتب', sealedConsent }]);
    }
    const dialog = new URL((trialOrigin(env) || 'https://www.facebook.com') + '/' + GRAPH_VERSION + '/dialog/oauth');
    dialog.search = new URLSearchParams({ client_id: env.FB_COMMENTS_APP_ID!, redirect_uri: env.FB_COMMENTS_REDIRECT_URI!,
      response_type: 'code', scope: (settings.mode === 'local' ? [...READ, REPLY] : READ).join(','), state: challenge, auth_type: 'rerequest' }).toString();
    return { url: dialog.href, challenge };
  }
  const consent = await current(api, env, body.challenge, id);
  if (!consent) return restart;
  if (consent === 'closed') return action === 'facebook-cancel' ? { done: true } : restart;
  const { pending, advance } = consent;
  if (action === 'facebook-cancel') return await advance() ? { done: true } : restart;
  if (action === 'facebook-pages') {
    if (pending.step === 'waiting') return { message: 'كمّل الموافقة في نافذة فيسبوك أو الغِ الطلب' };
    if (pending.step === 'select') return { pages: [pending.page] };
    const candidate = await exchange(env, pending.code, pageId);
    if (!candidate) return { message: 'صفحة المكتب مش موجودة ضمن الصفحات اللي بتديرها. راجع صلاحياتك وابدأ من جديد.' };
    if ('message' in candidate) return candidate;
    if (!await advance({ step: 'select', ...candidate, expires: pending.expires })) return restart;
    return { pages: [candidate.page] };
  }
  if (action !== 'facebook-confirm' || pending.step !== 'select' || body.pageId !== pageId) return restart;
  const value = pageGrant(env, pending.token);
  const feed = await pageFeed({ ...env, FB_COMMENTS_USER_TOKEN: value });
  if ('detail' in feed) return { message: feed.detail };
  if (pending.expires <= Date.now() || !await advance()) return restart;
  const saved = await api.metadata<{ updateOneApplicationVariable: boolean }>('mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }',
    { k: 'FB_COMMENTS_USER_TOKEN', v: value, a: env.APPLICATION_ID });
  return saved.updateOneApplicationVariable ? { done: true, pageId } : restart;
};
