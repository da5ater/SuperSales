import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const MAX_SEEN_PER_GROUP = 500;

const entryOf = (value) => {
  // The first version stored a bare array of ids.
  if (Array.isArray(value)) return { ids: value.filter((id) => typeof id === 'string'), backlog: false };
  if (value && typeof value === 'object' && Array.isArray(value.ids)) return { ids: value.ids.filter((id) => typeof id === 'string'), backlog: value.backlog === true };
  return null;
};

// { [groupLink]: { ids: postId[], backlog: boolean } }. `backlog` means the last run left posts unread or unsent,
// so the next one must not stop on posts it has seen. A missing or unreadable file starts empty: the worst case
// is re-reading posts the server dedupes anyway.
export const loadSeen = (file) => {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).flatMap(([link, value]) => {
      const entry = entryOf(value);
      return entry ? [[link, entry]] : [];
    }));
  } catch {
    return {};
  }
};

// Ids stay in the order they were sent (a run sends its posts newest first), so the last id is not always the
// newest post. The cap keeps the last MAX_SEEN_PER_GROUP ids of that order, each once.
export const addSeen = (seen, groupLink, postIds, backlog) => {
  const merged = [...new Set([...(seen[groupLink]?.ids ?? []), ...postIds])];
  return { ...seen, [groupLink]: { ids: merged.slice(-MAX_SEEN_PER_GROUP), backlog } };
};

// Tmp then rename, so a crash never leaves half a file.
export const saveSeen = (file, seen) => {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(seen));
  renameSync(temporary, file);
};
