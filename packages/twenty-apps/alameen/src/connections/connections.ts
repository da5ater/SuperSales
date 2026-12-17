// #148: الاتصالات, one card per outside account the system works through. This file is the pure part: what each
// account's check answered, turned into the state its card shows. src/connections/io.ts does the calls.
//
// Slice 1 reads the Meta Page token and the AI key already in the app's variables, and connects the AI key from
// the card. The Facebook sign-in, the Vivia browser session and the daily reconnect check on اليوم come next.

export type AccountKey = 'meta' | 'vivia' | 'ai';

// connected: works, no end date. expiring: works, ends in `daysLeft` days. reconnect: set but refused or
// unreachable. missing: never set. later: this account can't be connected from here yet.
export type ConnectionState = 'connected' | 'expiring' | 'reconnect' | 'missing' | 'later';

export type Connection = { account: AccountKey; state: ConnectionState; daysLeft: number | null; detail: string | null };

export const ACCOUNTS: readonly AccountKey[] = ['meta', 'vivia', 'ai'];

// A token that ends within this many days shows as expiring; a later end date shows as connected.
export const EXPIRING_DAYS = 14;

// What today's Page features use: publishing posts (#99) and reading their numbers (#50).
export const META_PAGE_SCOPES = ['pages_manage_posts', 'pages_read_engagement'] as const;

const DAY_MS = 86_400_000;

// Meta's /debug_token answer, `data` part. expires_at 0 means the token never expires (a Page token made from a
// long-lived user token).
export type MetaTokenInfo = { is_valid?: unknown; expires_at?: unknown; scopes?: unknown; error?: { message?: unknown } | null };

export type MetaCheck =
  | { kind: 'missing' }
  | { kind: 'token'; info: MetaTokenInfo }
  // debug_token itself failed, but the token still reads its own Page: valid, end date unknown.
  | { kind: 'readsPage' }
  | { kind: 'refused'; message: string }
  | { kind: 'unreachable'; message: string };

const daysUntil = (epochSeconds: number, now: Date) => Math.max(0, Math.ceil((epochSeconds * 1000 - now.getTime()) / DAY_MS));

export const metaConnection = (check: MetaCheck, now: Date): Connection => {
  const make = (state: ConnectionState, detail: string | null = null, daysLeft: number | null = null): Connection => ({ account: 'meta', state, daysLeft, detail });
  if (check.kind === 'missing') return make('missing');
  if (check.kind === 'readsPage') return make('connected', 'التوكن شغال، بس فيسبوك مقالش هيخلص إمتى');
  if (check.kind === 'refused') return make('reconnect', `فيسبوك رفض التوكن: ${check.message}`);
  if (check.kind === 'unreachable') return make('reconnect', `مش قادر أوصل لفيسبوك: ${check.message}`);

  const { info } = check;
  if (info.is_valid !== true) {
    const why = typeof info.error?.message === 'string' ? info.error.message : 'التوكن مبقاش صالح';
    return make('reconnect', `فيسبوك رفض التوكن: ${why}`);
  }
  // Some tokens (a system user's) come back with no scopes at all: only a list that names scopes can lack one.
  const scopes = Array.isArray(info.scopes) ? info.scopes.filter((scope): scope is string => typeof scope === 'string') : [];
  const lacking = scopes.length === 0 ? [] : META_PAGE_SCOPES.filter((scope) => !scopes.includes(scope));
  if (lacking.length > 0) return make('reconnect', `التوكن ناقصه صلاحية: ${lacking.join('، ')}`);

  const expiresAt = typeof info.expires_at === 'number' ? info.expires_at : 0;
  if (expiresAt <= 0) return make('connected', 'توكن الصفحة مبيخلصش');
  const daysLeft = daysUntil(expiresAt, now);
  if (daysLeft === 0) return make('reconnect', 'التوكن خلص');
  return daysLeft <= EXPIRING_DAYS ? make('expiring', null, daysLeft) : make('connected', null, daysLeft);
};

// The three AI_* variables (src/groups/llm.ts): all three set means the provider is in use, any empty means the
// local rules sort instead.
export type AiSettings = { baseUrl: string; apiKey: string; model: string };

export const aiSettings = (env: Readonly<Record<string, string | undefined>>): AiSettings | null => {
  const [baseUrl, apiKey, model] = [env.AI_BASE_URL, env.AI_API_KEY, env.AI_MODEL].map((value) => value?.trim() ?? '');
  return baseUrl && apiKey && model ? { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey, model } : null;
};

// unchecked: set, but not tried for this caller (only those who may connect spend a call on the provider).
export type AiCheck = { kind: 'missing' } | { kind: 'unchecked' } | { kind: 'ok' } | { kind: 'refused'; message: string } | { kind: 'unreachable'; message: string };

export const aiConnection = (check: AiCheck): Connection => {
  const make = (state: ConnectionState, detail: string | null = null): Connection => ({ account: 'ai', state, daysLeft: null, detail });
  if (check.kind === 'missing') return make('missing', 'من غيره القواعد المحلية بتفرز بوستات الجروبات');
  if (check.kind === 'ok') return make('connected');
  if (check.kind === 'unchecked') return make('connected', 'متسجل، وصاحب الحساب بيتأكد إنه شغال');
  if (check.kind === 'refused') return make('reconnect', `الخدمة رفضت المفتاح: ${check.message}`);
  return make('reconnect', `مش قادر أوصل للخدمة: ${check.message}`);
};

// Meta has no API for a personal profile: the kept browser session comes with the desktop app's sign-in window.
export const viviaConnection = (): Connection => ({
  account: 'vivia',
  state: 'later',
  daysLeft: null,
  detail: 'الدخول بيبقى من برنامج الكمبيوتر، في خطوة جاية',
});

// What the connect form sent, cleaned; a reason when it can't be tried.
export const readAiForm = (body: unknown): { settings: AiSettings } | { reason: string } => {
  const { baseUrl, apiKey, model } = (body ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const settings = { baseUrl: text(baseUrl).replace(/\/+$/, ''), apiKey: text(apiKey), model: text(model) };
  if (!settings.baseUrl || !settings.apiKey || !settings.model) return { reason: 'اكتب العنوان والمفتاح واسم الموديل' };
  if (!/^https?:\/\/[^\s/]+/i.test(settings.baseUrl)) return { reason: 'العنوان لازم يبدأ بـ https://' };
  return { settings };
};
