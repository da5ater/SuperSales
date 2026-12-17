import { createHash, randomUUID } from 'node:crypto';

// Same as the app's src/ids.ts uid(): uuid v5 under the app's namespace, so the watcher's row is the one the
// app's job registry (groups.watcher) names.
const APP_NAMESPACE = '723f1765-8d4f-4f03-b568-12cbc34d2d2c';
export const uuidV5 = (name, namespace = APP_NAMESPACE) => {
  const bytes = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(name)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const JOB = { ref: 'groups.watcher', module: 'groups', name: 'قراية الجروبات', heartbeatSeconds: 60 };
const STEP_INTERVAL_MS = 2000;
const ERROR_LENGTH = 500;
const WRITE_TIMEOUT_MS = 5000;
const MAX_POSTS_PER_REQUEST = 200;
// Twenty's largest page.
const MAX_REST_LIMIT = 200;
const DUPLICATE = 'A duplicate entry was detected';

export const createTwentyClient = ({ serverUrl, apiKey, maxGroups }) => {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };

  const gql = async (query, variables = {}) => {
    const response = await fetch(`${serverUrl}/graphql`, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.errors?.length) throw new Error(`GraphQL ${response.status}: ${JSON.stringify(body?.errors ?? body)}`);
    return body.data;
  };

  const watchedGroups = async () => {
    // Oldest first, so the same groups are read each day when more are watched than the cap.
    const limit = Math.min(maxGroups, MAX_REST_LIMIT);
    const response = await fetch(`${serverUrl}/rest/groups?filter=watched[eq]:true&order_by=createdAt[AscNullsFirst]&limit=${limit}`, { headers });
    if (!response.ok) throw new Error(`GET /rest/groups ${response.status}: ${await response.text()}`);
    const body = await response.json();
    return (body.data?.groups ?? [])
      .map((group) => ({ id: group.id, name: group.name, link: group.url?.primaryLinkUrl || null }))
      .filter((group) => group.link)
      .slice(0, maxGroups);
  };

  // Twenty refuses more than 200 rows per write, and the route takes whole chunks. Throws on the first chunk that
  // does not come back OK; the chunks before it were stored, and their ids are in `sent`.
  const sendPosts = async (group, posts, sent = []) => {
    let created = 0;
    let skipped = 0;
    for (let start = 0; start < posts.length; start += MAX_POSTS_PER_REQUEST) {
      const chunk = posts.slice(start, start + MAX_POSTS_PER_REQUEST);
      const response = await fetch(`${serverUrl}/s/group-posts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ group: { link: group.link, name: group.name }, posts: chunk.map(({ postId, text, postedAt, authorLink }) => ({ postId, text, postedAt, authorLink })) }),
      });
      const text = await response.text();
      const body = (() => {
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      })();
      if (!response.ok || !body || body.error) throw new Error(`POST /s/group-posts ${response.status}: ${text}`);
      created += body.created;
      skipped += body.skipped;
      sent.push(...chunk.map((post) => post.postId));
    }
    return { created, skipped };
  };

  // Facebook asked for a checkpoint, login or two-step: the app turns its group replies switch off. Throws when the
  // route does not answer OK; the caller logs that and goes on.
  const pauseReplies = async (reason) => {
    const response = await fetch(`${serverUrl}/s/group-replies-pause`, { method: 'POST', headers, body: JSON.stringify({ reason }) });
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {}
    // The route answers a refusal (the switch changed under it, no such switch) with 200 and { error }.
    if (!response.ok || !body || body.error) throw new Error(`POST /s/group-replies-pause ${response.status}: ${text}`);
  };

  return { gql, watchedGroups, sendPosts, pauseReplies };
};

const startRow = (now) => ({
  id: uuidV5(`jobRun.${JOB.ref}`),
  name: JOB.name,
  module: JOB.module,
  jobKey: JOB.ref,
  status: 'RUNNING',
  step: null,
  progress: null,
  runId: randomUUID(),
  startedAt: now.toISOString(),
  heartbeatAt: now.toISOString(),
  finishedAt: null,
  stopRequestedAt: null,
  stopRequestedBy: null,
  error: null,
});

const clampProgress = (progress) => (Number.isFinite(progress) ? Math.round(Math.min(100, Math.max(0, progress))) : null);

// Writes the start row under its fixed id; a row there already (the last run, or one in the trash) is restored and
// overwritten, and an overwrite that touches no row fails. Same rules as the app's src/running/track.ts.
const upsert = async (gql, row) => {
  try {
    await gql('mutation($data: [JobRunCreateInput!]!) { createJobRuns(data: $data) { id } }', { data: [row] });
  } catch (error) {
    if (!String(error).includes(DUPLICATE)) throw error;
    const { id, ...data } = row;
    await gql('mutation($id: UUID!) { restoreJobRuns(filter: { id: { eq: $id } }) { id } }', { id });
    const result = await gql('mutation($id: UUID!, $data: JobRunUpdateInput!) { updateJobRuns(filter: { id: { eq: $id } }, data: $data) { id } }', { id, data });
    if (!result.updateJobRuns.length) throw new Error(`jobRun ${id} was not there to overwrite`);
  }
};

// The watcher's own row on شغال دلوقتي. A write that fails is logged and never fails the run.
export const startJobRun = (gql, clock = () => new Date(), { writeTimeoutMs = WRITE_TIMEOUT_MS } = {}) => {
  const row = startRow(clock());
  let writes = Promise.resolve();
  let stopRequestedAt = null;
  const shown = { step: null, progress: null };
  let lastStepAt = 0;
  let stepTimer;
  let beatTimer;
  let finished = false;

  const queue = (what, write) => {
    writes = writes.then(write).catch((error) => console.error(`jobRun ${JOB.ref}: could not ${what}: ${error.message}`));
    return writes;
  };
  const update = (what, data) =>
    queue(what, async () => {
      const result = await gql(
        `mutation($data: JobRunUpdateInput!) { updateJobRuns(filter: { id: { eq: "${row.id}" }, runId: { eq: "${row.runId}" } }, data: $data) { id stopRequestedAt } }`,
        { data },
      );
      stopRequestedAt = result.updateJobRuns[0]?.stopRequestedAt ?? stopRequestedAt;
    });
  const beatLater = () => {
    clearTimeout(beatTimer);
    if (finished) return;
    beatTimer = setTimeout(() => stepTimer || write('beat', {}), JOB.heartbeatSeconds * 1000);
    beatTimer.unref();
  };
  const write = (what, data) => {
    beatLater();
    void update(what, { ...data, heartbeatAt: clock().toISOString() });
  };
  const writeStep = () => {
    stepTimer = undefined;
    lastStepAt = Date.now();
    write('write a step', { ...shown });
  };

  // True when the queued writes did not answer in time.
  const timesOut = async (what) => {
    let timeout;
    const timedOut = await Promise.race([
      writes.then(() => false),
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(true), writeTimeoutMs);
      }),
    ]);
    clearTimeout(timeout);
    if (timedOut) console.error(`jobRun ${JOB.ref}: its writes did not answer in ${writeTimeoutMs} ms (${what})`);
    return timedOut;
  };

  void queue('start', () => upsert(gql, row));
  beatLater();

  return {
    step: (text, progress) => {
      if (finished) return;
      shown.step = text;
      shown.progress = clampProgress(progress);
      if (stepTimer) return;
      const wait = lastStepAt + STEP_INTERVAL_MS - Date.now();
      if (wait <= 0) writeStep();
      else {
        stepTimer = setTimeout(writeStep, wait);
        stepTimer.unref();
      }
    },
    get stopRequested() {
      return stopRequestedAt !== null;
    },
    // Between groups: writes the pending step now (one extra write per group at most) and waits for the answer,
    // because only an answer to a write tells the watcher that someone pressed أوقف.
    checkStop: async () => {
      if (stepTimer) {
        clearTimeout(stepTimer);
        stepTimer = undefined;
        lastStepAt = Date.now();
      }
      write('check for a stop', { ...shown });
      // A stuck write must not hold the run: it goes on as not stopped, unless a stop was already seen.
      await timesOut('check for a stop');
      return stopRequestedAt !== null;
    },
    // status is DONE, STOPPED or FAILED; the last step is always written with the end.
    end: async (status, error = null) => {
      finished = true;
      clearTimeout(beatTimer);
      clearTimeout(stepTimer);
      const now = clock().toISOString();
      const data = { status, finishedAt: now, heartbeatAt: now, ...shown, error: error ? error.slice(0, ERROR_LENGTH) : null };
      void update('end the run', data);
      await timesOut('end the run');
    },
  };
};
