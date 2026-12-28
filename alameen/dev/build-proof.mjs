// Bind the complete output tree to the target's input key. A missing or damaged
// receipt is a cache miss, even if main.js or index.html still exists.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [action, root, key, receipt, main] = process.argv.slice(2);
function digest(paths) {
  const hash = createHash('sha256');
  function visit(path) {
    const full = join(root, path);
    const stat = lstatSync(full);
    hash.update(JSON.stringify([path, stat.mode & 0o111]));
    if (stat.isDirectory()) {
      hash.update('dir');
      for (const child of readdirSync(full).sort()) visit(join(path, child));
    } else if (stat.isFile()) {
      hash
        .update('file')
        .update(createHash('sha256').update(readFileSync(full)).digest());
    } else {
      throw new Error('Unsupported build output');
    }
  }
  for (const path of paths) visit(path);
  return hash.digest('hex');
}

try {
  const save = action === 'save';
  const proof = save
    ? { key, paths: readFileSync(0, 'utf8').trim().split('\n') }
    : JSON.parse(readFileSync(receipt, 'utf8'));
  if (
    !key ||
    proof.key !== key ||
    !proof.paths.length ||
    !proof.paths.every((p) => /^packages\/[\w-]+\/(build|dist)$/.test(p)) ||
    !proof.paths.some((p) => main.startsWith(p + '/')) ||
    !lstatSync(join(root, main)).isFile()
  )
    process.exit(1);

  const sha = digest(proof.paths);
  if (save) {
    writeFileSync(receipt, JSON.stringify({ ...proof, sha }) + '\n');
  } else {
    if (action !== 'check' || proof.sha !== sha) process.exit(1);
    console.log(proof.paths.join('\n'));
  }
} catch (error) {
  if (action === 'save') console.error(error.message);
  process.exitCode = 1;
}
