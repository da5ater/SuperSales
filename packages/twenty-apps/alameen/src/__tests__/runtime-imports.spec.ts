import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

// The SDK build replaces twenty-sdk/define with stubs in every logic-function and front-component bundle
// (twenty-sdk stub-twenty-sdk-define.plugin.ts): a constant such as STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS
// becomes an empty proxy at run time, so a comparison against it silently never matches (#82: the salesperson
// could not read People in a route). Code a bundle reaches takes standard ids from src/make-it-ours/state.ts.
const ENTRY_DIRS = ['logic-functions', 'front-components'];

const resolve = (from: string, specifier: string): string | null => {
  const base = specifier.startsWith('src/') ? join(SRC, specifier.slice(4)) : specifier.startsWith('.') ? join(from, '..', specifier) : null;
  if (!base) return null;
  return ['.ts', '.tsx', '/index.ts'].map((suffix) => base + suffix).find((path) => existsSync(path)) ?? null;
};

const reachable = (): Set<string> => {
  const seen = new Set<string>();
  const queue = ENTRY_DIRS.flatMap((dir) =>
    readdirSync(join(SRC, dir))
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => join(SRC, dir, name)),
  );
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
      const next = resolve(file, specifier);
      if (next) queue.push(next);
    }
  }
  return seen;
};

// Entity files (fields, objects, views) use it only inside their define*() config, which no bundle reads.
const ENTITY_FILE = /\.(field|object|view)\.ts$/;

describe('runtime imports', () => {
  it('takes no standard object id from twenty-sdk/define in code a bundle runs', () => {
    const offenders = [...reachable()]
      .filter((file) => !ENTITY_FILE.test(file))
      .filter((file) => /import \{[^}]*\bSTANDARD_OBJECT_UNIVERSAL_IDENTIFIERS\b[^}]*\} from 'twenty-sdk\/define'/.test(readFileSync(file, 'utf8')))
      .filter((file) => !/import \{ type STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS \}/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(SRC.length + 1));

    expect(offenders).toEqual([]);
  });
});
