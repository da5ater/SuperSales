import { createHash } from 'node:crypto';

// The alameen app's ids for the dev scripts and verify steps, which run outside the app's build: appUid(key) is
// uid(key) of packages/twenty-apps/alameen/src/ids.ts, a UUID v5 of the key under the app's id.
export const APP_ID = '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

const uuidV5 = (name, namespace) => {
  const h = createHash('sha1').update(Buffer.from(namespace.replace(/-/g, ''), 'hex')).update(name).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

export const appUid = (key) => uuidV5(key, APP_ID);
