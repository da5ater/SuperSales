#!/usr/bin/env node
// The merge train from GitHub's REST API alone. train.py's `gh pr list` is GraphQL, which cloud
// sessions refuse, so a cloud root or owner uses this one.
//   train.mjs status <project>       every open PR into base: state, CI, last push; then what to merge next
//   train.mjs head <project> <pr>    is <pr> the head of the train (the oldest ready PR)? exit 0 head, 1 wait, 2 not ready
// <project> is a name under projects/ (its `repo:` and `base:` lines are read).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BATCH_MAX = 6;
const BATCH_WAIT_MIN = 10;
const STUCK_MIN = 60;

const setting = (project, key) => {
  const text = readFileSync(join(HERE, 'projects', `${project}.md`), 'utf8');
  const match = text.match(new RegExp(`^${key}:\\s*(\\S+)`, 'm'));
  if (!match) throw new Error(`${project}: no ${key}: line`);
  return match[1];
};

const api = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 << 20 }));

const minutesSince = (iso) => Math.round((Date.now() - Date.parse(iso)) / 60000);

const ciState = (repo, sha) => {
  const runs = api(`repos/${repo}/commits/${sha}/check-runs?per_page=100`).check_runs;
  const combined = api(`repos/${repo}/commits/${sha}/status`);
  if (runs.length === 0 && combined.total_count === 0) return 'none';
  if (runs.some((run) => run.status !== 'completed') || combined.state === 'pending' && combined.total_count > 0) return 'running';
  const runsGreen = runs.every((run) => ['success', 'skipped', 'neutral'].includes(run.conclusion));
  return runsGreen && (combined.total_count === 0 || combined.state === 'success') ? 'green' : 'red';
};

const openPieces = (repo, base) =>
  api(`repos/${repo}/pulls?state=open&base=${base}&per_page=50`)
    .filter((pr) => pr.user.type !== 'Bot' && !pr.user.login.includes('dependabot'))
    .map((pr) => {
      const full = api(`repos/${repo}/pulls/${pr.number}`);
      const piece = {
        number: pr.number,
        branch: pr.head.ref,
        draft: pr.draft,
        conflict: full.mergeable === false,
        paths: new Set(api(`repos/${repo}/pulls/${pr.number}/files?per_page=100`).map((file) => file.filename)),
        ci: ciState(repo, pr.head.sha),
        idle: minutesSince(api(`repos/${repo}/commits/${pr.head.sha}`).commit.committer.date),
      };
      piece.ready = !piece.draft && piece.ci === 'green' && !piece.conflict;
      piece.state = piece.ready ? 'ready' : piece.draft ? 'draft' : piece.conflict ? 'conflict' : 'waiting';
      return piece;
    })
    .sort((a, b) => a.number - b.number);

const shares = (a, b) => [...a.paths].some((path) => b.paths.has(path));

const status = (project) => {
  const pieces = openPieces(setting(project, 'repo'), setting(project, 'base'));
  if (pieces.length === 0) return console.log('no open pieces');
  for (const piece of pieces) {
    const stuck = !piece.ready && piece.idle >= STUCK_MIN ? `  STUCK: no push for ${piece.idle} min` : '';
    console.log(`#${String(piece.number).padEnd(4)} ${piece.state.padEnd(8)} ci:${piece.ci.padEnd(7)} last push ${String(piece.idle).padStart(3)} min ago  ${piece.branch}${stuck}`);
  }
  console.log();
  const ready = pieces.filter((piece) => piece.ready);
  for (const piece of ready.filter((piece) => piece.branch.startsWith('batch/'))) {
    console.log(`merge batch PR #${piece.number} with --merge once its full verify is green`);
  }
  // Ready pieces that share a file land together; the rest merge alone in number order.
  let groups = [];
  for (const piece of ready.filter((piece) => !piece.branch.startsWith('batch/'))) {
    const hit = groups.filter((group) => group.some((other) => shares(piece, other)));
    groups = groups.filter((group) => !hit.includes(group)).concat([[...hit.flat(), piece]]);
  }
  for (const group of groups) {
    group.sort((a, b) => a.number - b.number);
    const numbers = (list) => list.map((piece) => `#${piece.number}`).join(' ');
    if (group.length === 1) {
      const coming = pieces.filter((other) => !other.ready && shares(other, group[0]));
      const waited = group[0].idle;
      console.log(coming.length > 0 && waited < BATCH_WAIT_MIN
        ? `hold ${numbers(group)} up to ${BATCH_WAIT_MIN - waited} more min: ${numbers(coming)} shares files and is not ready yet`
        : `merge alone: ${numbers(group)}`);
      continue;
    }
    const shared = [...new Set(group.flatMap((a) => group.filter((b) => b !== a).flatMap((b) => [...a.paths].filter((path) => b.paths.has(path)))))].sort();
    console.log(`batch: ${numbers(group.slice(0, BATCH_MAX))}  (${shared.length} shared files: ${shared.slice(0, 8).map((path) => basename(path)).join(', ')})`);
    if (group.length > BATCH_MAX) console.log(`next batch: ${numbers(group.slice(BATCH_MAX))}`);
  }
  if (ready.length === 0) console.log('nothing ready to merge');
};

// Only the head does the final base merge and full pass; the others wait, so develop is merged in once per piece.
const head = (project, number) => {
  const pieces = openPieces(setting(project, 'repo'), setting(project, 'base'));
  const piece = pieces.find((candidate) => candidate.number === number);
  if (!piece) {
    console.log(`#${number} is not an open PR into ${setting(project, 'base')}`);
    return 2;
  }
  if (!piece.ready) {
    console.log(`#${number} not ready: ${piece.state}, ci ${piece.ci}`);
    return 2;
  }
  const first = pieces.find((candidate) => candidate.ready);
  if (first.number === number) {
    console.log(`#${number} is head of the train`);
    return 0;
  }
  console.log(`#${number} waits for #${first.number}`);
  return 1;
};

const [command, project, number] = process.argv.slice(2);
if (command === 'status' && project) status(project);
else if (command === 'head' && project && Number(number) > 0) process.exitCode = head(project, Number(number));
else {
  console.error('usage: train.mjs status <project> | head <project> <pr>');
  process.exitCode = 2;
}
