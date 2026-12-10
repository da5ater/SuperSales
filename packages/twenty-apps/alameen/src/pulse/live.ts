// A live feed of one object's record events for a front component, over Twenty's own event stream (the one its
// record tables use): a `graphql-sse` subscription on /metadata, then addQueryToEventStream to say which object
// to hear. It is a small fetch-based client because the component runs in a worker and `graphql-sse` would be one
// more dependency for forty lines of the protocol (distinct-connections mode: a POST that answers
// text/event-stream, one `event: next` per payload).

type Authorization = () => string;

const SUBSCRIPTION = `subscription($eventStreamId: String!) {
  onEventSubscription(eventStreamId: $eventStreamId) {
    eventStreamId
    objectRecordEventsWithQueryIds { objectRecordEvent { action objectNameSingular recordId } queryIds }
  }
}`;
const ADD_QUERY = `mutation($input: AddQuerySubscriptionInput!) { addQueryToEventStream(input: $input) }`;

export type RecordEvent = { action: string; objectNameSingular: string; recordId: string };

type Payload = { data?: { onEventSubscription?: { objectRecordEventsWithQueryIds?: { objectRecordEvent: RecordEvent }[] } | null } };

const post = (url: string, authorization: Authorization, body: object, accept: string, signal: AbortSignal) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: accept, Authorization: authorization() }, body: JSON.stringify(body), signal });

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

// Calls onEvent for every create, update or delete of `objectNameSingular` in the workspace, and onConnected each
// time the stream is up (the first time and after a reconnect: the caller reloads then, for what it missed).
// Returns the function that stops it.
export const listenToObject = ({
  url,
  authorization,
  objectNameSingular,
  onEvent,
  onConnected,
}: {
  url: string;
  authorization: Authorization;
  objectNameSingular: string;
  onEvent: (event: RecordEvent) => void;
  onConnected: () => void;
}): (() => void) => {
  const stop = new AbortController();

  const connect = async () => {
    const eventStreamId = crypto.randomUUID();
    const response = await post(url, authorization, { query: SUBSCRIPTION, variables: { eventStreamId } }, 'text/event-stream', stop.signal);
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
          const result = await post(
            url,
            authorization,
            { query: ADD_QUERY, variables: { input: { eventStreamId, queryId: `alameen-${objectNameSingular}`, operationSignature: { objectNameSingular, variables: {} } } } },
            'application/json',
            stop.signal,
          );
          const answer = (await result.json()) as { data?: { addQueryToEventStream?: boolean }; errors?: unknown };
          if (answer.errors || answer.data?.addQueryToEventStream !== true) throw new Error(`addQueryToEventStream: ${JSON.stringify(answer)}`);
          onConnected();
        }
        for (const { objectRecordEvent } of payload.data?.onEventSubscription?.objectRecordEventsWithQueryIds ?? []) onEvent(objectRecordEvent);
      }
    }
  };

  void (async () => {
    while (!stop.signal.aborted) {
      try {
        await connect();
      } catch (error) {
        if (stop.signal.aborted) return;
        console.warn('live feed lost, retrying', error);
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  })();

  return () => stop.abort();
};
