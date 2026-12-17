# Trust badge (موثّق)

A listing is موثّق (#114, slice 1) while three dated parts hold: the property's papers seen (`papersCheckedAt` on the property), our visit to it (`visitedAt` on the listing, the time of `visitPhoto`, counted only once Mohamed approved it: `visitApprovedAt` at or after `visitedAt`), and the owner's last confirmation (`lastConfirmedAt`), on an AVAILABLE listing. The badge holds until `trustedUntil` = lastConfirmedAt + 30 days for a sale, 14 for a rent (`src/trust/badge.ts`, LAPSE_DAYS), so it lapses by itself with no nightly job. The live capture page (photo + GPS + distance check) is slice 2; QR, second-person approval and the report page are later.

## Sub-features

- `end date` `listing-trust` (on `listing.*`: property, dealType, status, lastConfirmedAt, visitedAt, visitApprovedAt) and `listing-trust-property` (on `property.*`: papersCheckedAt, that property's listings) write `trustedUntil` only when it changes, in updates of up to 200; nothing listens to it. Run with no record (executeOneLogicFunction, empty payload) `listing-trust` recomputes every listing: the backfill and the repair after the موثّق switch (crm module) was off.
- `decision` `crm.visit.approve` صورة الزيارة on اليوم: a listing (AVAILABLE, RESERVED or UNCONFIRMED) whose visitedAt has no approval at or after it; line صورة زيارة مستنية موافقتك with the listing name, detail زرناه <day>, money the asking price, version the visitedAt. Approve الصورة تمام writes visitApprovedAt now, refused when the photo changed since the row or is already approved.
- `Mohamed only` both seats read visitApprovedAt and trustedUntil but cannot write them (READ_ONLY_FIELDS in `src/roles/access.ts`); the queue route refuses their approve (`mayApprove` needs update on `approve.fields`).
- `realtor line` searchListings puts listings whose trustedUntil is ahead first, then by price; a badged card adds `✓ موثّق، اتأكد <day>`.
- `display` the listing page's بيانات العرض shows موثّق لحد, زرناه يوم, صورة الزيارة and the approval day; كل العروض has a موثّق لحد column. Vivia may say visitedAt and trustedUntil, never the photo or the approval.

## How to get to it (user POV)

- Open a listing: بيانات العرض has موثّق لحد (relative), زرناه يوم and صورة الزيارة. Open اليوم as Mohamed: صورة الزيارة rows with الصورة تمام.

## Driving it with verify.mjs

- **Decision.** `trust-visit-decision`: a probe property with papers seen and an AVAILABLE sale listing confirmed now; setting visitedAt makes the صورة الزيارة item appear in the queue route (version = visitedAt) and on اليوم, while trustedUntil stays empty.
- **Seats.** `trust-seat-cannot-approve`: the agent's updateListing of visitApprovedAt is refused, his read of it works, and his approve through /s/decisions/act answers ok:false with nothing written.
- **Approve.** `trust-approve`: الصورة تمام as the verify Admin; trustedUntil becomes lastConfirmedAt + 30 days; the item leaves the queue; a second approve answers ok:false.
- **Lapse.** `trust-lapse`: lastConfirmedAt 31 days ago gives a trustedUntil in the past; a fresh confirmation with dealType RENT gives +14 days; papersCheckedAt cleared on the property empties trustedUntil.
- **Cleanup.** `cleanup-trust`: soft-deletes the probes, their marks and events.

`--only sign-in,trust-visit-decision,trust-seat-cannot-approve,trust-approve,trust-lapse,cleanup-trust`. Needs the agent login (ALAMEEN_TEST_LOGINS=1, set by up.sh).
