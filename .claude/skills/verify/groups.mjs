// The step groups of the pass, found by reading this folder. A step module registers itself with
//   export const group = { name, order, steps, scope? };
// so a new feature edits no shared list (every piece of 2026-12-12 edited the same lines of verify.mjs and
// scope-map.mjs, and every merge of develop conflicted there). `name` is the feature (features/<name>.md), `order`
// places it in the full pass (ties run by name), `steps` is the module's xSteps function, and `scope` lists extra
// files that can affect this group, as [{ glob, why }], added to whatever scope-map.mjs gives those files.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REGISTERS = /^export const group = /m;

// Only files that register are imported: the measuring scripts in this folder run when imported.
const files = readdirSync(HERE).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && REGISTERS.test(readFileSync(join(HERE, f), 'utf8')));

export const MODULES = (await Promise.all(files.map(async (file) => ({ file, ...(await import(`./${file}`)).group }))))
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

const seen = new Set(['people']);
for (const m of MODULES) {
  if (typeof m.name !== 'string' || typeof m.order !== 'number' || typeof m.steps !== 'function') {
    throw new Error(`${m.file}: export const group = { name: string, order: number, steps: function, scope? }`);
  }
  if (seen.has(m.name)) throw new Error(`${m.file}: group "${m.name}" is registered twice`);
  seen.add(m.name);
}
