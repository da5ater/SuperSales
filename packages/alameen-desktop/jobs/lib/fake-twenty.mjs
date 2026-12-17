import { createServer } from 'node:http';

// Just enough of Twenty for the watcher's tests: /rest/groups, /s/group-posts (dedupes by postId like the real
// route), /s/group-replies-pause and /graphql for the jobRun mutations. Everything it was asked is recorded.
export const startFakeTwenty = async ({ groups, apiKey = 'test-key' }) => {
  const state = { stopWhen: () => false, stopRequested: false, failIngestFor: new Set(), failPauses: false };
  const groupQueries = [];
  const ingests = [];
  const jobRuns = [];
  const pauses = [];
  const stored = new Set();
  const read = (request) =>
    new Promise((resolve) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => resolve(body ? JSON.parse(body) : null));
    });

  const server = createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Bearer ${apiKey}`) return reply(401, { error: 'bad key' });
    const { pathname, searchParams } = new URL(request.url, 'http://fake');
    if (pathname === '/rest/groups') {
      groupQueries.push(request.url);
      const limit = Number(searchParams.get('limit')) || groups.length;
      return reply(200, { data: { groups: groups.slice(0, limit).map(({ id, name, link }) => ({ id, name, url: { primaryLinkUrl: link } })) } });
    }
    const body = await read(request);
    if (pathname === '/s/group-posts') {
      if (state.failIngestFor.has(body.group.link)) return reply(500, { error: 'boom' });
      ingests.push(body);
      const fresh = body.posts.filter((post) => !stored.has(post.postId));
      for (const post of fresh) stored.add(post.postId);
      return reply(200, { created: fresh.length, skipped: body.posts.length - fresh.length });
    }
    if (pathname === '/s/group-replies-pause') {
      pauses.push(body);
      if (state.failPauses === 'refuse') return reply(200, { error: 'حد غيّر المفتاح ده قبلك' });
      if (state.failPauses) return reply(500, { error: 'boom' });
      return reply(200, { ok: true });
    }
    if (pathname === '/graphql') {
      if (body.query.includes('createJobRuns')) {
        jobRuns.push({ kind: 'create', data: body.variables.data[0] });
        return reply(200, { data: { createJobRuns: [{ id: body.variables.data[0].id }] } });
      }
      if (body.query.includes('updateJobRuns')) {
        jobRuns.push({ kind: 'update', data: body.variables.data });
        if (state.stopWhen(body.variables.data)) state.stopRequested = true;
        return reply(200, { data: { updateJobRuns: [{ id: 'row', stopRequestedAt: state.stopRequested ? new Date().toISOString() : null }] } });
      }
    }
    return reply(404, { error: 'not found' });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    apiKey,
    ingests,
    jobRuns,
    // The bodies POSTed to /s/group-replies-pause.
    pauses,
    groupQueries,
    // Answers 500 to every /s/group-posts call for this group link.
    failIngestFor: (link) => state.failIngestFor.add(link),
    // 'refuse' answers 200 with { error }, the way the route refuses; anything else is a 500.
    failPauses: (how = 'crash') => {
      state.failPauses = how;
    },
    // Called with each jobRun update's data; once it returns true every answer carries stopRequestedAt.
    stopWhen: (predicate) => {
      state.stopWhen = predicate;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
};
