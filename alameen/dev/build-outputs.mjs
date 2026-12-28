// Prints, one per line, the repo-relative paths that `nx build <project>` leaves behind (the project's own output
// and the outputs of every project it depends on) even when a required directory is missing. build-cache.sh stores and restores these.
// Usage: node build-outputs.mjs <repo-root> <nx-project>
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [root, project] = process.argv.slice(2);
if (!root || !project) { console.error('usage: build-outputs.mjs <repo-root> <nx-project>'); process.exit(64); }

const scratch = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'build-outputs-'));
const file = join(scratch, 'graph.json');
const run = spawnSync('npx', ['nx', 'graph', `--file=${file}`], { cwd: root, encoding: 'utf8' });
if (run.status !== 0) { console.error(run.stderr || run.stdout); process.exit(1); }
const { graph } = JSON.parse(readFileSync(file, 'utf8'));
rmSync(scratch, { recursive: true, force: true });
if (!graph.nodes[project]) { console.error(`no nx project ${project}`); process.exit(1); }

const closure = new Set([project]);
const visit = (name) => {
  for (const { target } of graph.dependencies[name] ?? []) {
    if (graph.nodes[target] && !closure.has(target)) { closure.add(target); visit(target); }
  }
};
visit(project);

const paths = new Set();
for (const name of closure) {
  const { root: projectRoot, targets } = graph.nodes[name].data;
  const build = targets?.build;
  if (!build) continue;
  // Nested subpackage outputs in shared and UI are historical. Their build
  // emits one dist root. Never silently drop a missing dependency from proof.
  paths.add(build.options?.outputPath ?? projectRoot + '/dist');
}
console.log([...paths].sort().join('\n'));
