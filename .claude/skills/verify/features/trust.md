# Trust badge (موثّق)

A listing is موثّق (#114, slice 1) while three dated parts hold: the property's papers seen (`papersCheckedAt` on the property), our visit to it (`visitedAt` and `visitPhoto` on the listing, counted only while Mohamed's approval is for that exact visit: `visitApprovedFor` equals `visitKey(visitedAt, photo fileId)`, `<ISO time>|<fileId>`; any other time or photo needs a new approval; `visitApprovedAt` is only the day shown), and the owner's last confirmation (`lastConfirmedAt`), on an AVAILABLE listing. The badge holds until `trustedUntil` = lastConfirmedAt + 30 days for a sale, 14 for a rent (`src/trust/badge.ts`, LAPSE_DAYS), so it lapses by itself with no nightly job. The live capture page (photo + GPS + distance check) is slice 2; QR, second-person approval and the report page are later.

## Sub-features

- `end date` `listing-trust` (on `listing.*`: property, dealType, status, lastConfirmedAt, visitedAt, visitPhoto, visitApprovedFor) and `listing-trust-property` (on `property.*`: papersCheckedAt, that property's listings) write `trustedUntil` only when it changes, in updates of up to 200; nothing listens to it. Run with no record (executeOneLogicFunction, empty payload) `listing-trust` recomputes every listing: the backfill and the repair after the موثّق switch (crm module) was off. Its timeout is 300 s: a full run makes one update per distinct end date.
- `decision` `crm.visit.approve` صورة الزيارة on اليوم: a listing (AVAILABLE, RESERVED or UNCONFIRMED) with a visit time and photo whose visitApprovedFor is not that visit's key; line صورة زيارة مستنية موافقتك with the listing name, detail زرناه <day>, money the asking price, version the visit key. Approve الصورة تمام writes visitApprovedFor = the key and visitApprovedAt = now, guarded on the approval it replaces; refused when the visit changed since the row or is already approved; a re-read after the write that shows another visit, or fails, puts the old approval back.
- `Mohamed only` both seats read visitApprovedAt, visitApprovedFor and trustedUntil but cannot write them (READ_ONLY_FIELDS in `src/roles/access.ts`); they still write visitedAt and visitPhoto (the brother takes the photos), and any such change asks Mohamed again. The queue route refuses a seat's approve (`mayApprove` needs update on `approve.fields`) and its skip or snooze of such a type, and its row carries no approve label for them.
- `realtor line` searchListings puts listings whose trustedUntil is ahead first, then by price; a badged card adds `✓ موثّق، اتأكد <day>`.
- `display` the listing page's بيانات العرض shows موثّق لحد, زرناه يوم, صورة الزيارة and the approval day; كل العروض has a موثّق لحد column. Vivia says none of the badge fields yet: a raw visit date or end date would contradict the badge (a derived "badged now" is a later slice).

## How to get to it (user POV)

- Open a listing: بيانات العرض has موثّق لحد (relative), زرناه يوم and صورة الزيارة. Open اليوم as Mohamed: صورة الزيارة rows with الصورة تمام.

## Driving it with verify.mjs

- **Decision.** `trust-visit-decision`: a probe property with papers seen and an AVAILABLE sale listing confirmed now; uploading a visit photo and setting visitedAt makes the صورة الزيارة item appear in the queue route (version = the visit key) and on اليوم; listing-trust run on the probe by executeOneLogicFunction reads it and leaves trustedUntil empty.
- **Seats.** `trust-seat-cannot-approve`: the agent can update the listing's name, but his updateListing of visitApprovedAt or visitApprovedFor is refused with PERMISSION_DENIED; his read of them works; his queue row has no approve label; his approve and skip through /s/decisions/act answer the exact refusals, with nothing written and the item still in the Admin's queue.
- **Approve.** `trust-approve`: الصورة تمام as the verify Admin; visitApprovedFor becomes the visit key and trustedUntil lastConfirmedAt + 30 days; the item leaves the queue; a second approve answers ok:false.
- **Changed visit.** `trust-visit-changed`: visitedAt moved two hours earlier empties trustedUntil and brings the decision back with the new key; approving it restores the end date.
- **Lapse.** `trust-lapse`: lastConfirmedAt 31 days ago gives a trustedUntil in the past; a fresh confirmation with dealType RENT gives +14 days; papersCheckedAt cleared on the property empties trustedUntil.
- **Cleanup.** `cleanup-trust`: soft-deletes the probes, their marks and events.

`--only sign-in,trust-visit-decision,trust-seat-cannot-approve,trust-approve,trust-visit-changed,trust-lapse,cleanup-trust`. Needs the agent login (ALAMEEN_TEST_LOGINS=1, set by up.sh).
