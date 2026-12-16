import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Field 22 of /proc/<pid>/stat is the start time in clock ticks. The command name (field 2) may hold spaces and
// parentheses, so count from the last ")".
export const processStartTime = (pid) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null;
  } catch {
    return null;
  }
};

const isLive = (lock) => {
  if (!Number.isInteger(lock?.pid) || typeof lock.startTime !== 'string') return false;
  // A reused pid has another start time, so a bare pid is never enough.
  return processStartTime(lock.pid) === lock.startTime;
};

// Takes the lock, or returns null when a live run holds it. The file is created exclusively, so two runs starting
// together cannot both win; a lock of a dead process is taken over.
export const acquireLock = (file) => {
  mkdirSync(dirname(file), { recursive: true });
  const mine = JSON.stringify({ pid: process.pid, startTime: processStartTime(process.pid) });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, mine, { flag: 'wx' });
      return () => {
        // Only remove a lock that is still ours.
        try {
          if (readFileSync(file, 'utf8') === mine) rmSync(file);
        } catch {}
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let held = null;
      try {
        held = JSON.parse(readFileSync(file, 'utf8'));
      } catch {}
      if (isLive(held)) return null;
      rmSync(file, { force: true });
    }
  }
  return null;
};
