import { readFileSync } from 'node:fs';

import { startFakeFacebook } from './fake-facebook.mjs';

// node jobs/lib/fake-facebook-cli.mjs <port> <groups.json>   groups.json is { "/groups/slug": [{ postId, text, author, age }] }
const [port, groupsFile] = process.argv.slice(2);
if (!groupsFile) {
  console.error('usage: fake-facebook-cli.mjs <port> <groups.json>');
  process.exit(2);
}
const fake = await startFakeFacebook({ groups: JSON.parse(readFileSync(groupsFile, 'utf8')), port: Number(port) });
console.log(fake.origin);
process.on('SIGTERM', () => fake.close().then(() => process.exit(0)));
process.on('SIGINT', () => fake.close().then(() => process.exit(0)));
