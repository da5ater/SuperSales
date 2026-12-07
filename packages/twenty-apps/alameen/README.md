# alameen

The Al-Amin Twenty app: the Desouk real-estate objects (Property, Sighting, Listing, Area) with Arabic
labels, built with `twenty-sdk` so Twenty's core stays untouched. A standalone yarn project, not part of
the root workspaces.

- Ship a change: bump `version` in `package.json`, then run `alameen/dev/app.sh` from the repo root. It
  builds, publishes the new version, flags the app pre-installed (new workspaces get it on creation) and
  installs it on every workspace still on an older version. `alameen/dev/app.sh --check` only reports.
- Never change a key passed to `uid()` in `src/ids.ts`, and never rename or remove a field in one version
  (add, migrate, then drop in a later version). `yarn test` snapshots every id and fails on a change.
- Checks: `yarn lint`, `yarn typecheck`, `yarn test` (CI job `alameen-app`).
