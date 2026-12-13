#!/usr/bin/env node
// Which version of the alameen app app.sh ships, so a feature PR never bumps package.json (#166). package.json
// carries the released version and only the release bumps it. A dev stack whose app changed since its last
// publish publishes a derived version above that one on its own: 0.19.12 -> 0.19.13-dev.1 -> 0.19.13-dev.2.
// Twenty orders prerelease versions by semver, so each is higher than the last and below the next release.
// The box and the desktop shell (native mode) never derive: they get released versions only.
//   app-version.mjs <package.json version> <published version or ''> <same|changed|unknown> <derive|strict>
// prints "<version> <publish|keep>", or exits 1 with the reason. "same" means the app built now is the one
// published as <published>; "unknown" means this stack has no record of what it published.

// x.y.z or x.y.z-dev.N, as [x, y, z, N] with N = Infinity for a release (a release outranks its prereleases).
const parse = (version) => {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-dev\.(\d+))?$/.exec(version);
  if (!match) throw new Error(`"${version}" is not x.y.z or x.y.z-dev.N`);
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? Infinity : Number(match[4])];
};

export const compareVersions = (a, b) => {
  const [left, right] = [parse(a), parse(b)];
  const difference = left.map((part, index) => (part === right[index] ? 0 : part - right[index])).find((part) => part !== 0) ?? 0;
  return Math.sign(difference);
};

// The next dev version above a published one: 0.19.12 -> 0.19.13-dev.1, 0.19.13-dev.4 -> 0.19.13-dev.5.
export const nextDevVersion = (published) => {
  const [major, minor, patch, dev] = parse(published);
  return dev === Infinity ? `${major}.${minor}.${patch + 1}-dev.1` : `${major}.${minor}.${patch}-dev.${dev + 1}`;
};

export const pickVersion = ({ base, published, publishedBuild, derive }) => {
  parse(base);
  if (/-/.test(base)) throw new Error(`package.json says ${base}: it carries released versions only (x.y.z)`);
  if (!published || compareVersions(base, published) > 0) return { version: base, publish: true };
  if (!derive && compareVersions(base, published) < 0) throw new Error(`package.json says ${base} but ${published} is already published: versions only go up`);
  if (publishedBuild === 'same') return { version: published, publish: false };
  if (!derive) {
    // A box or desktop without a record of what it published keeps the old rule: same version, assumed same app.
    if (publishedBuild === 'unknown') return { version: published, publish: false };
    throw new Error(`the app changed since ${published} was published: bump "version" in packages/twenty-apps/alameen/package.json (the release does this)`);
  }
  // A dev stack with no record of its last publish publishes again rather than guess: a dev version is cheap.
  return { version: nextDevVersion(published), publish: true };
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [base, published, publishedBuild, mode] = process.argv.slice(2);
  try {
    if (!['same', 'changed', 'unknown'].includes(publishedBuild) || !['derive', 'strict'].includes(mode)) {
      throw new Error('usage: app-version.mjs <version> <published> <same|changed|unknown> <derive|strict>');
    }
    const { version, publish } = pickVersion({ base, published, publishedBuild, derive: mode === 'derive' });
    console.log(`${version} ${publish ? 'publish' : 'keep'}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
