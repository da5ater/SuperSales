import { needsNewToken } from 'src/front-components/app-route';

// A live feed of one object's record events for a front component, over Twenty's own event stream (the one its
// record tables use): a `graphql-sse` subscription on /metadata, then addQueryToEventStream to say which object
// to hear. It is a small fetch-based client because the component runs in a worker and `graphql-sse` would be one
// more dependency for forty lines of the protocol (distinct-connections mode: a POST that answers
// text/event-stream, one `event: next` per payload).

type Authorization = () => string;
// Asks the host for a new app token (they expire) and answers it, or null when none could be had.
type RefreshAuthorization = () => Promise<string | null>;

const BACKOFF_START_MS = 2000;
const BACKOFF_CAP_MS = 30_000;

// The wait after the nth failure in a row (1-based): 2 s, 4 s, 8 s ... never more than 30 s.
export const backoffMs = (failures: number): number => Math.min(BACKOFF_CAP_MS, BACKOFF_START_MS * 2 ** Math.max(0, failures - 1));

const SUBSCRIPTION = `subscription($eventStreamId: String!) {
  onEventSubscription(eventStreamId: $eventStreamId) {
    eventStreamId
    objectRecordEventsWithQueryIds { objectRecordEvent { action objectNameSingular recordId } queryIds }
  }
}`;
const ADD_QUERY = `mutation($input: AddQuerySubscriptionInput!) { addQueryToEventStream(input: $input) }`;

export type RecordEvent = { action: string; objectNameSingular: string; recordId: string };

type Payload = { data?: { onEventSubscription?: { objectRecordEventsWithQueryIds?: { objectRecordEvent: RecordEvent }[] } | null } };

const post = async (url: string, authorization: Authorization, refresh: RefreshAuthorization, body: object, accept: string, signal: AbortSignal) => {
  const send = () =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: accept, Authorization: authorization() }, body: JSON.stringify(body), signal });
  const response = await send();
  // An expired app token: get a new one once and send again (authorization() reads the new one).
  if (!(await needsNewToken(response)) || !(await refresh())) return response;
  return send();
};

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });

// Splits an event stream into its `data:` payloads (one per blank-line-terminated event).
export const dataOfEvents = (chunk: string): { events: string[]; rest: string } => {
  const parts = chunk.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? '';
  const events = parts.flatMap((part) => {
    const data = part
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    return data ? [data] : [];
  });
  return { events, rest };
};

// Calls onEvent for every create, update or delete of the `objectNames` in the workspace, and onConnected each
// time the stream is up (the first time and after a reconnect: the caller reloads then, for what it missed).
// Returns the function that stops it.
export const listenToObject = ({
  url,
  authorization,
  refresh,
  objectNames,
  onEvent,
  onConnected,
}: {
  url: string;
  authorization: Authorization;
  refresh: RefreshAuthorization;
  objectNames: readonly string[];
  onEvent: (event: RecordEvent) => void;
  onConnected: () => void;
}): (() => void) => {
  const stop = new AbortController();

  // One attempt owns its own signal, so whatever way it ends (an error, the stream closing, stop) its request
  // is cancelled and not left open.
  const connect = async (signal: AbortSignal, up: () => void) => {
    const eventStreamId = crypto.randomUUID();
    const response = await post(url, authorization, refresh, { query: SUBSCRIPTION, variables: { eventStreamId } }, 'text/event-stream', signal);
    if (!response.ok || !response.body) throw new Error(`event stream ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let added = false;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const { events, rest } = dataOfEvents(buffer + decoder.decode(value, { stream: true }));
      buffer = rest;
      for (const data of events) {
        const payload = JSON.parse(data) as Payload & { errors?: unknown };
        if (payload.errors) throw new Error(`event stream: ${JSON.stringify(payload.errors)}`);
        // The first payload is empty: the stream exists now, so the query can be added to it.
        if (!added) {
          added = true;
          for (const objectNameSingular of objectNames) {
            const result = await post(
              url,
              authorization,
              refresh,
              { query: ADD_QUERY, variables: { input: { eventStreamId, queryId: `alameen-${objectNameSingular}`, operationSignature: { objectNameSingular, variables: {} } } } },
              'application/json',
              signal,
            );
            const answer = (await result.json()) as { data?: { addQueryToEventStream?: boolean }; errors?: unknown };
            if (answer.errors || answer.data?.addQueryToEventStream !== true) throw new Error(`addQueryToEventStream: ${JSON.stringify(answer)}`);
          }
          up();
        }
        for (const { objectRecordEvent } of payload.data?.onEventSubscription?.objectRecordEventsWithQueryIds ?? []) onEvent(objectRecordEvent);
      }
    }
  };

  void (async () => {
    let failures = 0;
    let warned = false;
    while (!stop.signal.aborted) {
      const attempt = new AbortController();
      const abortAttempt = () => attempt.abort();
      stop.signal.addEventListener('abort', abortAttempt);
      try {
        await connect(attempt.signal, () => {
          failures = 0;
          warned = false;
          onConnected();
        });
      } catch (error) {
        if (stop.signal.aborted) return;
        // One warning per streak of failures, not one per retry.
        if (!warned) console.warn('live feed lost, retrying', error);
        warned = true;
      } finally {
        stop.signal.removeEventListener('abort', abortAttempt);
        attempt.abort();
      }
      failures += 1;
      await sleep(backoffMs(failures), stop.signal);
    }
  })();

  return () => stop.abort();
};
