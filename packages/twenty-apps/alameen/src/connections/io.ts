import { type AiCheck, type AiSettings, type MetaCheck } from 'src/connections/connections';
import { type createApi } from 'src/jobs/api';
import { facebookConfig } from 'src/posts/facebook';
import { userWorkspaceIdOfToken } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Fetch = typeof fetch;
type Env = Readonly<Record<string, string | undefined>>;

// A check that hangs must not hold the page: each outside call gets this long.
const CHECK_MS = 8000;

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));

const getJson = async (fetchImpl: Fetch, url: string, init: RequestInit = {}) => {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(CHECK_MS) });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { response, body };
};

const errorMessage = (body: Record<string, unknown>, status: number) => {
  const error = body.error as { message?: unknown } | string | undefined;
  if (typeof error === 'string') return error;
  return typeof error?.message === 'string' ? error.message : `HTTP ${status}`;
};

// The Page token in FB_PAGE_TOKEN asks Meta about itself (/debug_token): valid, its scopes, its end date. Meta
// refuses debug_token for some token kinds; then a read of the Page with the same token still proves it works.
export const checkMeta = async (env: Env, fetchImpl: Fetch = fetch): Promise<MetaCheck> => {
  const config = facebookConfig(env);
  if (!config) return { kind: 'missing' };
  const token = encodeURIComponent(config.token);
  try {
    const debug = await getJson(fetchImpl, `${config.graphUrl}/debug_token?input_token=${token}&access_token=${token}`);
    const data = debug.body.data as Record<string, unknown> | undefined;
    if (debug.response.ok && data && typeof data === 'object') return { kind: 'token', info: data };
    const page = await getJson(fetchImpl, `${config.graphUrl}/${encodeURIComponent(config.pageId)}?fields=id&access_token=${token}`);
    if (page.response.ok && !page.body.error) return { kind: 'readsPage' };
    return { kind: 'refused', message: errorMessage(page.body, page.response.status) };
  } catch (error) {
    return { kind: 'unreachable', message: failure(error) };
  }
};

// The cheapest call that proves the key and the model both work: one chat completion of one token, the same
// endpoint src/groups/llm.ts sorts with.
export const checkAi = async (settings: AiSettings | null, fetchImpl: Fetch = fetch): Promise<AiCheck> => {
  if (!settings) return { kind: 'missing' };
  try {
    const { response, body } = await getJson(fetchImpl, `${settings.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
      body: JSON.stringify({ model: settings.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }),
    });
    if (response.ok && Array.isArray(body.choices)) return { kind: 'ok' };
    return { kind: 'refused', message: errorMessage(body, response.status) };
  } catch (error) {
    return { kind: 'unreachable', message: failure(error) };
  }
};

// Saving an app variable is a Settings → Applications write: Twenty lets it only for a role with the
// APPLICATIONS permission (application-variable.resolver.ts), the Admin today. The card shows Connect only to them.
// A token that names no person (a cron run) may not connect.
export const mayConnect = async (api: Api, token = process.env.TWENTY_APP_ACCESS_TOKEN): Promise<boolean> => {
  if (!userWorkspaceIdOfToken(token)) return false;
  try {
    const data = await api.metadata<{ currentUser: { currentUserWorkspace: { permissionFlags: unknown } | null } | null }>(
      '{ currentUser { currentUserWorkspace { permissionFlags } } }',
    );
    const flags = data.currentUser?.currentUserWorkspace?.permissionFlags;
    return Array.isArray(flags) && flags.includes('APPLICATIONS');
  } catch {
    return false;
  }
};

// Twenty stores a secret variable encrypted (AI_API_KEY is isSecret in application.config.ts).
export const saveAiSettings = async (api: Api, applicationId: string, settings: AiSettings) => {
  const values: [string, string][] = [['AI_BASE_URL', settings.baseUrl], ['AI_API_KEY', settings.apiKey], ['AI_MODEL', settings.model]];
  for (const [key, value] of values) {
    await api.metadata('mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }', {
      k: key,
      v: value,
      a: applicationId,
    });
  }
};
