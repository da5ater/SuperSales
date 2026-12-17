# Vault import

The real records Mohamed kept in his Obsidian vault before the system existed (#52, B13): the broker list `Research/fb-data/2026-11-27 brokers.csv` becomes Offices, the `07 Calls/` notes become Calls (with the person called and the note's text as a Note on the call), and the `05 Deals/` notes become Deals. `alameen/dev/import-vault.mjs <vault>` prints the plan and writes nothing; `--apply` writes. Every imported row has a fixed id made from its source (the phone, or the note's path), so a rerun creates nothing, a row someone deleted stays deleted, and a phone already on an office or a person links to that record instead of making a second one. Steps live in `vault-import.mjs`, against the fake vault in `alameen/dev/fixtures/vault/`.

## Sub-features

- `plan` the dry run: counts per object, every row's name, every skipped note or unknown column with its reason, and no writes.
- `apply` the write: offices with their phone, people, calls with their person, date and note, deals with their price and notes.
- `rerun` a second `--apply` creates nothing, and a deleted import is not brought back.

## How to get to it (user POV)

- On the laptop: `node alameen/dev/import-vault.mjs "<vault folder>"`, read the plan, then the same with `--apply`. For the desktop app's workspace run it with the app's env (`ALAMEEN_BACKEND=native`).
- المكاتب: the brokers, each with its phone.
- المكالمات: the imported calls; a call's page shows its note.
- الصفقات: the imported deals.

## Driving it with verify.mjs

- **Plan.** `vault-import-plan`: the dry run on the fake vault lists every office, call and deal, names the bad phone and the unknown column, and the API finds none of the rows.
- **Apply.** `vault-import-apply`: `--apply` creates them; the API reads each office's phone, each call's person, date and linked note, and each deal's price and notes; the office's page and the call's page show their names.
- **Rerun.** `vault-import-rerun`: a second `--apply` says nothing to import and the counts stay; an office deleted after the import is not recreated by a third run.
