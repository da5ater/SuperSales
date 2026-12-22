import { GRAPH_VERSION } from 'src/posts/facebook';

// Publishing is a separate grant. A Page token alone cannot tell us which tasks
// the operator has or whether the user declined part of the requested access.
const READ = ['pages_show_list', 'pages_manage_metadata', 'pages_read_engagement', 'pages_read_user_content'];
const REPLY = 'pages_manage_engagement';

export type PageFeed =
  | { state: 'missing' | 'reconnect'; detail: string }
  | { state: 'available' | 'subscribed'; pageId: string; appId: string; replyMissing: string[] };

type Env = Readonly<Record<string, string | undefined>>;
type Row = Record<string, unknown>;

const rows = (body: Row): Row[] => {
  if (!Array.isArray(body.data) || !body.data.every((item) => item && typeof item === 'object')) throw new Error('Invalid Graph list');
  return body.data;
};

const reconnect = (detail: string): PageFeed => ({ state: 'reconnect', detail });

// Never follow a provider-supplied next URL (can contain credentials). If the
// selected item is absent from an incomplete list, refuse a write.
export const pageFeed = async (
  env: Env,
  subscribe?: { pageId: unknown; appId: unknown },
  fetchImpl: typeof fetch = fetch,
): Promise<PageFeed> => {
  const pageId = env.FB_PAGE_ID?.trim();
  const appId = env.FB_COMMENTS_APP_ID?.trim();
  const user = env.FB_COMMENTS_USER_TOKEN?.trim();
  if (!pageId || !appId || !user) return { state: 'missing', detail: 'استقبال التعليقات مش متوصل' };
  if (!/^\d+$/.test(pageId) || !/^\d+$/.test(appId)) return reconnect('راجع رقم الصفحة ورقم التطبيق');
  if (subscribe && (pageId !== subscribe.pageId || appId !== subscribe.appId)) return reconnect('الصفحة أو التطبيق اتغيّر، اتأكد تاني');

  const base = env.FB_GRAPH_URL?.trim().replace(/\/+$/, '') || 'https://graph.facebook.com';
  const signal = AbortSignal.timeout(12000);
  const graph = async (path: string, token: string, fields?: string[]) => {
    const response = await fetchImpl(`${base}/${GRAPH_VERSION}/${path}`, {
      method: fields ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}` },
      body: fields ? new URLSearchParams({ subscribed_fields: fields.join(',') }) : undefined,
      redirect: 'error',
      signal,
    });
    if (!response.ok) throw new Error('Graph refused');
    const data = (await response.json()) as Row;
    if (!data || typeof data !== 'object' || data.error) throw new Error('Invalid Graph response');
    return data;
  };

  try {
    const [app, permissions, pages] = await Promise.all([
      graph('app?fields=id', user),
      graph('me/permissions', user),
      graph('me/accounts?fields=id,tasks&limit=100', user),
    ]);
    if (app.id !== appId) return reconnect('التوكن لتطبيق تاني');
    const granted = new Set(rows(permissions).filter((row) => row.status === 'granted').map((row) => row.permission));
    const missing = READ.filter((permission) => !granted.has(permission));
    if (missing.length) return reconnect(`صلاحيات ناقصة: ${missing.join('، ')}`);

    const page = rows(pages).find((entry) => entry.id === pageId);
    if (!page) return reconnect('الصفحة مش ظاهرة ضمن صفحات الحساب، اختارها في صلاحيات فيسبوك');
    const tasks = Array.isArray(page.tasks) ? page.tasks : [];
    if (!tasks.includes('MANAGE') && !tasks.includes('PROFILE_PLUS_FULL_CONTROL')) return reconnect('محتاج مهمة إدارة الصفحة عشان تشترك');
    const replyMissing = granted.has(REPLY) ? [] : [REPLY];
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
    if (fields.includes('feed')) return { ...checked, state: 'subscribed' };
    if (!subscribe) return { ...checked, state: 'available' };

    const wanted = [...fields, 'feed'];
    const result = await graph(path, token, wanted);
    const confirmed = await readFields();
    if (result.success !== true || !wanted.every((name) => confirmed.includes(name))) return reconnect('فيسبوك مأكّدش الاشتراك، اتأكد تاني');
    return { ...checked, state: 'subscribed' };
  } catch {
    // Neither Graph's response nor a transport error is safe to show to a caller.
    return reconnect('تعذّر التأكد من الصلاحيات والاشتراك. اتأكد تاني أو جدّد التوكن');
  }
};
