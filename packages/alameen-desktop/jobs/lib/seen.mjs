import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const MAX_SEEN_PER_GROUP = 500;

// { [groupLink]: postId[] } with the newest id last. A missing or unreadable file starts empty: the worst case is
// re-reading posts the server dedupes anyway.
export const loadSeen = (file) => {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

// Keeps the newest MAX_SEEN_PER_GROUP ids of the group, each once.
export const addSeen = (seen, groupLink, postIds) => {
  const merged = [...new Set([...(seen[groupLink] ?? []), ...postIds])];
  return { ...seen, [groupLink]: merged.slice(-MAX_SEEN_PER_GROUP) };
};

// Tmp then rename, so a crash never leaves half a file.
export const saveSeen = (file, seen) => {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(seen));
  renameSync(temporary, file);
};
