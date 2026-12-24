import { pageUser } from 'src/connections/facebook-grant';
import { GRAPH_VERSION } from 'src/posts/facebook';

// Publishing is a separate grant. A Page token alone cannot tell us which tasks
// the operator has or whether the user declined part of the requested access.
export const READ = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content'];
export const REPLY = 'pages_manage_engagement';

export type PageFeed =
  | { state: 'missing' | 'reconnect'; detail: string; retryOnly?: boolean }
  | { state: 'available' | 'subscribed'; pageId: string; appId: string; replyMissing: string[] };

type Env = Readonly<Record<string, string | undefined>>;
type Row = Record<string, unknown>;

const rows = (body: Row): Row[] => {
  if (!Array.isArray(body.data) || !body.data.every((item) => item && typeof item === 'object')) throw new Error('Invalid Graph list');
  return body.data;
};

export const pagePermissions = (permissions: Row) => {
  const permissionsList = rows(permissions);
  const granted = (permission: string) => {
    const matches = permissionsList.filter((entry) => entry.permission === permission);
    return matches.length === 1 && matches[0].status === 'granted';
  };
  const missing = READ.filter((permission) => !granted(permission));
  return { missing, canReply: granted(REPLY) };
};

const reconnect = (detail: string): PageFeed => ({ state: 'reconnect', detail });

// Never follow a provider-supplied next URL (can contain credentials). If the
// selected item is absent from an incomplete list, refuse a write.
export const pageFeed = async (
  env: Env,
  subscribe?: { pageId: unknown; appId: unknown },
  fetchImpl: typeof fetch = fetch,
  onAuthorized?: (token: string) => void,
  onReadable?: (token: string) => void,
): Promise<PageFeed> => {
  const pageId = env.FB_PAGE_ID?.trim();
  const appId = env.FB_COMMENTS_APP_ID?.trim();
  const user = pageUser(env);
  if (!pageId || !appId || !user) {
    const missing = [!pageId && 'FB_PAGE_ID', !appId && 'FB_COMMENTS_APP_ID', !user && 'تسجيل الدخول بفيسبوك'].filter(Boolean);
    return { state: 'missing', detail: `ناقص لتوصيل التعليقات: ${missing.join('، ')}` };
  }
  if (!/^[1-9]\d{0,39}$/.test(pageId) || !/^[1-9]\d{0,39}$/.test(appId)) return reconnect('راجع رقم الصفحة ورقم التطبيق');
  if (subscribe && (pageId !== subscribe.pageId || appId !== subscribe.appId)) return reconnect('الصفحة أو التطبيق اتغيّر، اتأكد تاني');

  const base = env.FB_GRAPH_URL?.trim().replace(/\/+$/, '') || 'https://graph.facebook.com';
  const signal = AbortSignal.timeout(12000);
  const refused = new Error('Access denied');
  const graph = async (path: string, token: string, fields?: string[]) => {
    const response = await fetchImpl(`${base}/${GRAPH_VERSION}/${path}`, {
      method: fields ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}` },
      body: fields ? new URLSearchParams({ subscribed_fields: fields.join(',') }) : undefined,
      redirect: 'error',
      signal,
    });
    if (response.status === 401 || response.status === 403) throw refused;
    const data = (await response.json()) as Row;
    if (data?.error && typeof data.error === 'object' && 'code' in data.error && data.error.code === 190) throw refused;
    if (!response.ok || !data || typeof data !== 'object' || data.error) throw new Error('Invalid Graph response');
    return data;
  };

  try {
    const [app, permissions] = await Promise.all([
      graph('app?fields=id', user),
      graph('me/permissions', user),
    ]);
    if (app.id !== appId) return reconnect('تسجيل الدخول لتطبيق تاني');
    const { missing, canReply } = pagePermissions(permissions);
    if (missing.length) return reconnect(`فعّل صلاحيات الصفحة ${pageId} من فيسبوك: ${missing.join('، ')}`);

    const pages = await graph('me/accounts?fields=id,tasks&limit=100', user);
    const selected = rows(pages).filter((entry) => entry.id === pageId);
    if (!selected.length) return reconnect(`الصفحة ${pageId} مش ظاهرة ضمن صفحات الحساب، اختارها في صلاحيات فيسبوك`);
    if (selected.length !== 1) return reconnect('فيسبوك رجّع أكتر من سجل لنفس الصفحة، راجع صلاحيات الحساب');
    const [page] = selected;
    const tasks = Array.isArray(page.tasks) ? page.tasks : [];
    if (!tasks.includes('MANAGE') && !tasks.includes('PROFILE_PLUS_FULL_CONTROL')) return reconnect('محتاج مهمة إدارة الصفحة عشان تشترك');
    const replyMissing = canReply ? [] : [REPLY];
    if (!tasks.includes('MODERATE') && !tasks.includes('PROFILE_PLUS_MODERATE') && !tasks.includes('PROFILE_PLUS_FULL_CONTROL')) replyMissing.push('MODERATE');

    const token = (await graph(`${pageId}?fields=access_token`, user)).access_token;
    if (typeof token !== 'string' || !token || (await graph('me?fields=id', token)).id !== pageId) return reconnect('مش قادر أتأكد من هوية الصفحة');

    const path = `${pageId}/subscribed_apps`;
    const readFields = async (): Promise<string[]> => {
      const list = await graph(`${path}?fields=id,subscribed_fields&limit=100`, token);
      // A row without an identifiable app might hold our existing fields.
      // Check the complete response before deciding that adding feed is safe.
      if (list.paging !== undefined && (!list.paging || typeof list.paging !== 'object' || Array.isArray(list.paging) || 'next' in list.paging)) {
        throw new Error('Incomplete subscriptions');
      }
      const subscriptions = new Map<string, string[]>();
      for (const { id, subscribed_fields: fields } of rows(list)) {
        if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || subscriptions.has(id)) throw new Error('Ambiguous app identity');
        if (!Array.isArray(fields) || !fields.every((field) => typeof field === 'string' && /^\w+$/.test(field))) throw new Error('Unknown subscriptions');
        subscriptions.set(id, fields);
      }
      return subscriptions.get(appId) ?? [];
    };
    const fields = await readFields();
    const checked = { appId, pageId, replyMissing };
    if (fields.includes('feed')) {
      onReadable?.(token);
      if (!replyMissing.length) onAuthorized?.(token);
      return { ...checked, state: 'subscribed' };
    }
    if (!subscribe) return { ...checked, state: 'available' };

    const wanted = [...fields, 'feed'];
    const result = await graph(path, token, wanted);
    const confirmed = await readFields();
    if (result.success !== true || !wanted.every((name) => confirmed.includes(name))) return reconnect('فيسبوك مأكّدش الاشتراك، اتأكد تاني');
    return { ...checked, state: 'subscribed' };
  } catch (error) {
    // Neither Graph's response nor a transport error is safe to show to a caller.
    if (error === refused) return reconnect(`فيسبوك رفض الوصول للصفحة ${pageId}. جدّد صلاحيات التطبيق في فيسبوك وسجّل الدخول من جديد.`);
    return { state: 'reconnect', retryOnly: true, detail: 'تعذّر التأكد من الصلاحيات والاشتراك. اضغط «اتأكد تاني» بعد شوية.' };
  }
};
