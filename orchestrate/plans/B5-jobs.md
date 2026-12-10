# B5 jobs PR plan (2026-12-08)

Goal: the two jobs #35 still needs, plus #55: the Area price per m² roll-up and the 30-day listing freshness chain, as cron logic functions in the `alameen` Twenty app. Design settled by plans/B5.md (U4, U5, invariants) and Mohamed's answers (E = 7, W = 14); architect skipped (`skip: design settled by plans/B5.md`).

## Data shape

Record vs derived (#42): jobs only write derived fields; they never edit what a person typed.

New derived fields (written only by jobs, labelled so a user sees they are computed):
- Area.medianPricePerM2 (exists, CURRENCY): median of normalized SALE sighting prices of the last 180 days in the area.
- Property.marketEstimate (CURRENCY, nullable) سعر السوق التقديري: area.medianPricePerM2 × sizeM2; null when either is missing.
- Listing.askingGapPercent (NUMBER, nullable) فرق عن السوق %: (askingPrice − property.marketEstimate) / marketEstimate × 100, SALE listings only; null otherwise.
- A Listings view `أعلى من السوق` filtering askingGapPercent > 20 (#55 "flags a wide gap").

Pure functions (vitest, no I/O):
- `normalizePerM2(price, unit, sizeM2)`: TOTAL ÷ sizeM2, PER_M2 as is, PER_QIRAT ÷ 175; null when size missing for TOTAL.
- `median(values)`.
- `freshnessStep(listing, now)` → `none | unconfirm | escalate | withdraw`, a table on the age of lastConfirmedAt: < 30 d none; ≥ 30 d and AVAILABLE → unconfirm; ≥ 37 d and UNCONFIRMED and no escalation task yet → escalate; ≥ 44 d and UNCONFIRMED → withdraw. Only AVAILABLE → UNCONFIRMED → WITHDRAWN; RESERVED/SOLD/WITHDRAWN never move.

Wrappers (I/O):
- Area roll-up: nightly cron; reads SALE sightings with property area and size; writes only areas whose value changed, then property.marketEstimate and listing.askingGapPercent only where changed.
- Freshness: daily cron; per stale listing, first ensure the one open call Task for that step (find by task target + title before create), then set status. Crash between the two converges on the next run.

## Hard invariants (builder meets, reviewer tests)
1. Rent never counts: RENT sightings and listings are excluded everywhere.
2. Idempotent: a second run of either job writes nothing and creates no task.
3. Jobs never write a record field a person types (status is the one exception, AVAILABLE → UNCONFIRMED → WITHDRAWN only).
4. Every query stays inside the workspace the function runs in.
5. Bulk, not per-row round trips where the client allows (#41: batch SQL-like updates); report rows touched.

## Units (each ends in a check)
- J0 Prove a cron logic function runs on the dev stack (worker, local driver) and can read and write app records; a manual trigger path for verify. Blocking: if it cannot run, stop and report.
- J1 Area roll-up + estimates + gap view. vitest + one live trigger + second trigger writes nothing.
- J2 Freshness. vitest with a moved clock (29, 30, 37, 44 days); live: a listing confirmed 31 days back → UNCONFIRMED + one task; trigger again → still one task.
- Verify steps for both, proving state after reload.
