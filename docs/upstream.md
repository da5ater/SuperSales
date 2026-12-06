# Twenty upstream

This repo is Twenty (twentyhq/twenty) with our modules on top. Twenty's history is kept, so upstream releases merge in like any branch.

## Pull a new Twenty release

```bash
git remote add upstream https://github.com/twentyhq/twenty.git   # once
git fetch upstream tag vX.Y.Z --no-tags
git switch -c upstream-vX.Y.Z develop
git merge vX.Y.Z
git rm -rq .github/workflows/<each new upstream workflow>   # keep only ci.yaml
git rev-parse vX.Y.Z > .github/upstream-base
```

Open the branch as a PR into `develop` and merge it with a merge commit (not squash), so the upstream history stays.

## What differs from upstream

- `README.md` is ours.
- `.github/workflows/` holds only `ci.yaml`: lint and typecheck of the projects a change touches (`nx affected`). Twenty's own workflows are removed; they need large runners and would spend this private repo's Actions minutes.
- `.github/upstream-base` is the Twenty commit last merged. CI diffs against it when the PR's base has no Twenty code yet.
