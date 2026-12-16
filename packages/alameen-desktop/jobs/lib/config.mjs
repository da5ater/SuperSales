import { homedir } from 'node:os';
import { join } from 'node:path';

export class ConfigError extends Error {}

// The desktop shell's default data dir (src-tauri config.rs) plus group-watcher, so `--login` signs in to the
// profile the shell's daily run uses.
const defaultDir = (env) =>
  join(env.XDG_DATA_HOME?.trim() || join(homedir(), '.local/share'), 'com.alameen.desktop/group-watcher');

const positiveInteger = (env, name, fallback) => {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new ConfigError(`${name} must be a whole number of 1 or more, got "${raw}"`);
  return value;
};

// "3000-8000" is a random pause range; a bare number is a fixed one.
export const parsePauseRange = (raw) => {
  const match = /^(\d+)(?:-(\d+))?$/.exec(raw.trim());
  if (!match) throw new ConfigError(`WATCHER_SCROLL_PAUSE_MS must look like "3000-8000", got "${raw}"`);
  const min = Number(match[1]);
  const max = match[2] === undefined ? min : Number(match[2]);
  if (max < min) throw new ConfigError(`WATCHER_SCROLL_PAUSE_MS range is backwards: "${raw}"`);
  return { min, max };
};

const required = (env, name) => {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`${name} is required`);
  return value;
};

// The only place the environment is read: everything after this takes the typed object.
export const readConfig = (env) => {
  const serverUrl = required(env, 'ALAMEEN_SERVER_URL').replace(/\/+$/, '');
  try {
    new URL(serverUrl);
  } catch {
    throw new ConfigError(`ALAMEEN_SERVER_URL must be a URL, got "${serverUrl}"`);
  }
  const dir = env.ALAMEEN_WATCHER_DIR?.trim() || defaultDir(env);
  return {
    serverUrl,
    apiKey: required(env, 'ALAMEEN_API_KEY'),
    dir,
    profileDir: join(dir, 'profile'),
    seenFile: join(dir, 'seen.json'),
    screenshotsDir: join(dir, 'screenshots'),
    lockFile: join(dir, 'watcher.lock'),
    facebookOrigin: (env.FACEBOOK_ORIGIN?.trim() || 'https://www.facebook.com').replace(/\/+$/, ''),
    maxPosts: positiveInteger(env, 'WATCHER_MAX_POSTS', 40),
    maxAgeDays: positiveInteger(env, 'WATCHER_MAX_AGE_DAYS', 3),
    maxGroups: positiveInteger(env, 'WATCHER_MAX_GROUPS', 30),
    pauseMs: parsePauseRange(env.WATCHER_SCROLL_PAUSE_MS || '3000-8000'),
    chrome: env.WATCHER_CHROME?.trim() || undefined,
    headed: env.WATCHER_HEADED === '1',
  };
};

// The login mode needs only where the profile is and which site to open.
export const readLoginConfig = (env) => {
  const dir = env.ALAMEEN_WATCHER_DIR?.trim() || defaultDir(env);
  return {
    profileDir: join(dir, 'profile'),
    lockFile: join(dir, 'watcher.lock'),
    facebookOrigin: (env.FACEBOOK_ORIGIN?.trim() || 'https://www.facebook.com').replace(/\/+$/, ''),
    chrome: env.WATCHER_CHROME?.trim() || undefined,
  };
};

export const makePause = ({ min, max }) => () => new Promise((resolve) => setTimeout(resolve, min + Math.random() * (max - min)));
