// Prints, one per line, the repo-relative paths that `nx build <project>` leaves behind (the project's own output
// and the outputs of every project it depends on) and that exist now. build-cache.sh stores and restores these.
// Usage: node build-outputs.mjs <repo-root> <nx-project>
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
  // A build target that declares no outputs (twenty-server's) still leaves {projectRoot}/dist.
  for (const out of build?.outputs?.length ? build.outputs : ['{projectRoot}/dist']) {
    const path = out
      .replace('{projectRoot}', projectRoot)
      .replace('{workspaceRoot}/', '')
      .replace('{options.outputPath}', build.options?.outputPath ?? '');
    if (path && !path.includes('{') && existsSync(join(root, path))) paths.add(path.replace(/^\.\//, ''));
  }
}
console.log([...paths].sort().join('\n'));
