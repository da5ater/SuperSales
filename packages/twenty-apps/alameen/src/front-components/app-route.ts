// The one way a front component talks to the app's own routes (`/s/...`). The app token the host hands a component
// expires (30 min by default), so a 401 asks the host for a new one the way the SDK client does
// (twenty-client-template.ts: `frontComponentHostCommunicationApi.requestAccessTokenRefresh()`, then the new token
// goes back into process.env) and sends the request once more.

const TOKEN_KEY = 'TWENTY_APP_ACCESS_TOKEN';

type HostApi = { requestAccessTokenRefresh?: () => Promise<string> };

export const apiUrl = (): string => process.env.TWENTY_API_URL ?? '';
export const accessToken = (): string => `Bearer ${process.env[TOKEN_KEY]}`;

let refreshing: Promise<string | null> | null = null;

// One refresh at a time, whoever asks: parallel 401s (a route call and the live feed) share it.
export const refreshAccessToken = (): Promise<string | null> => {
  const requestRefresh = (globalThis as { frontComponentHostCommunicationApi?: HostApi }).frontComponentHostCommunicationApi?.requestAccessTokenRefresh;
  if (typeof requestRefresh !== 'function') return Promise.resolve(null);
  refreshing ??= requestRefresh()
    .then((token) => {
      if (typeof token !== 'string' || token.length === 0) return null;
      process.env[TOKEN_KEY] = token;
      return token;
    })
    .catch((error: unknown) => {
      console.error('app token refresh failed', error);
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
};

// POSTs `body` to an app route and returns its JSON; throws "<status>" on a failure that a new token does not fix.
export const callRoute = async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
  const send = () =>
    fetch(`${apiUrl()}/s${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: accessToken() }, body: JSON.stringify(body) });
  let response = await send();
  if (response.status === 401 && (await refreshAccessToken())) response = await send();
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json() as Promise<T>;
};
