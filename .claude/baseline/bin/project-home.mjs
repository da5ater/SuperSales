#!/usr/bin/env node
// A project's personal home: the branch home/<project> of this config repo, for anything you use on a project that its own
// repo or team does not want (a verifier, scripts, the catch-up ledger). Plain git, any agent.
//   project-home.mjs path <project>          clone or update it, print the folder
//   project-home.mjs push <project> "msg"    commit everything in it and push
// Folder: ~/.cache/project-home/<project>. Remote: $PROJECT_HOME_REMOTE or this repo's origin.
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const g = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const [cmd, project, msg] = process.argv.slice(2);
if (!['path', 'push'].includes(cmd) || !project) { console.error('project-home.mjs path|push <project> ["msg"]'); process.exit(2); }
const remote = process.env.PROJECT_HOME_REMOTE ?? g(dirname(fileURLToPath(import.meta.url)), 'remote', 'get-url', 'origin');
const branch = `home/${project}`; const dir = join(homedir(), '.cache/project-home', project);
const ref = `+${branch}:refs/remotes/origin/${branch}`;
if (!existsSync(join(dir, '.git'))) { mkdirSync(dir, { recursive: true }); g(dir, 'init', '-q', '-b', branch); g(dir, 'remote', 'add', 'origin', remote); g(dir, 'config', 'user.name', 'project-home'); g(dir, 'config', 'user.email', 'project-home@localhost'); }
try { g(dir, 'fetch', '-q', 'origin', ref); try { g(dir, 'rebase', '-q', `origin/${branch}`); } catch { g(dir, 'rebase', '--abort'); } } catch { /* the branch does not exist yet: the first push makes it */ }
if (cmd === 'path') console.log(dir);
else { g(dir, 'add', '-A'); try { g(dir, 'commit', '-q', '-m', msg ?? 'update'); } catch { /* nothing to commit */ } g(dir, 'push', '-q', 'origin', `HEAD:${branch}`); console.log(`pushed ${branch}`); }
