// Runs before yarn install in Shared builds. Keep this dependency-free.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  readlinkSync,
} from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const target = process.argv[2];
if (!['front', 'server'].includes(target))
  throw new Error('Expected front or server');

const hash = createHash('sha256');
function add(value) {
  hash.update(String(Buffer.byteLength(value)) + ':').update(value);
}
function git(...args) {
  return execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024 });
}
function file(path) {
  add(path);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return add('missing');
  add(String(stat.mode & 0o111));
  add(stat.isSymbolicLink() ? 'link' : 'file');
  add(stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path));
}

// Only these two build-time tools use emitted code as their input. Their generated
// indexes and package manifests remain ordinary byte-for-byte inputs below.
const generators = ['twenty-shared', 'twenty-ui'].map(
  (pkg) => 'packages/' + pkg + '/scripts/generateBarrels.ts',
);
add('build-v2');
add(target);
add(
  [process.platform, process.arch, process.versions.node.split('.')[0]].join(
    '/',
  ),
);
for (const path of generators) {
  add(path);
  if (!existsSync(path) || !lstatSync(path).isFile()) {
    file(path);
    continue;
  }
  add(stripTypeScriptTypes(readFileSync(path, 'utf8'), { mode: 'transform' }));
}

const skip = target === 'front' ? 'twenty-server' : 'twenty-front';
const siblingDependency =
  target === 'front' ? 'twenty-emails' : 'twenty-front-component-renderer';
const paths = [
  'packages',
  'package.json',
  'yarn.lock',
  'nx.json',
  'tsconfig.base.json',
  '.yarnrc.yml',
  '.nvmrc',
  '.yarn/patches',
  '.yarn/releases',
  '.prettier*',
  ...[
    'packages/' + skip + '/src',
    'packages/' + siblingDependency + '/src',
    'packages/twenty-apps',
    'packages/alameen-desktop',
    ...generators,
  ].map((path) => ':(exclude)' + path),
];
// The index supplies file modes and blob IDs. Add the actual working contents
// for unstaged and untracked files, including binary changes and deletions.
add(git('ls-files', '--stage', '-z', '--', ...paths));
const dirty = git(
  'ls-files',
  '-mo',
  '--exclude-standard',
  '-z',
  '--',
  ...paths,
);
for (const path of dirty.toString().split('\0').filter(Boolean).sort())
  file(path);

// Nx also loads ignored workspace and project dotenv variants. up.sh replaces
// the two app .env files; server connection settings are runtime-only.
const projects = [
  'twenty-' + target,
  'twenty-shared',
  'twenty-ui',
  'twenty-sdk',
  'twenty-client-sdk',
  target === 'front' ? 'twenty-front-component-renderer' : 'twenty-emails',
];
for (const dir of ['.', ...projects.map((name) => 'packages/' + name)]) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).sort()) {
    if (!/^\.(env(?:\..*)?|.+\.env)$/.test(name) || name === '.env.example')
      continue;
    if (name === '.env' && dir === 'packages/twenty-' + target) continue;
    file(dir + '/' + name);
  }
}
if (target === 'front') {
  // up.sh creates .env from this example and sets only the two runtime ports/URLs.
  const base = 'packages/twenty-front/.env';
  const path = existsSync(base) ? base : base + '.example';
  if (existsSync(path)) {
    add(
      readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .filter((line) =>
          /^\s*(?:export\s+)?[A-Za-z_][A-Za-z_0-9]*\s*=/.test(line),
        )
        .filter((line) => !/^REACT_APP_(PORT|SERVER_BASE_URL)=/.test(line))
        .join('\n'),
    );
  }
}
for (const name of Object.keys(process.env).sort()) {
  if (
    name === 'NODE_ENV' ||
    name === 'NX_LOAD_DOT_ENV_FILES' ||
    (target === 'front' &&
      /^(VITE_|REACT_APP_|IS_DEBUG_MODE$|ANALYZE$)/.test(name) &&
      !/^REACT_APP_(PORT|SERVER_BASE_URL)$/.test(name))
  ) {
    add(name);
    add(process.env[name]);
  }
}
console.log(hash.digest('hex'));
