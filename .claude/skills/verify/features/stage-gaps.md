# Stage gaps and Vivia progress

B16 slice 5 (#82): a salesperson opening a buyer or seller sees what the person's stage still needs filled in, and a
listing shows how far along its Vivia checklist is. Steps live in `stage-gaps.mjs`.

## Sub-features

- `stage-missing` Person.stageMissing (ناقص للمرحلة) lists what the person's buyer and seller stage still need, from the
  one registry `src/fields/stage-requirements.ts`: phone, source, budget (an active wish with a budget above 0; priceWanted is the
  seller's asking price and not read), money readiness, a wish (active or paused), the booked time (ناقص المعاد
  المحجوز, a call or a shoot), the viewing mode, a listing, the lost reason. A buyer or seller stage that holds both adds
  both lists. Empty means nothing is missing. It shows on the العميل tab, on the buyers and sellers boards right after
  the name, and in ناقصهم بيانات on الناس.
- `stage-gaps` the logic functions stage-gaps (person create or edit of the stage or any fact it reads, plus a nightly run
  over people on a board or holding a gap at 06:25), stage-gaps-wish (Wish.buyer, budgetMax, status) and stage-gaps-listing (Listing.owner). They write only
  stageMissing, which no trigger listens to. Switch: ناقص للمرحلة on صحة الأقسام.
- `vivia-progress` Listing.viviaProgress (تقدم فيفيا): (16 - missing) / 16, written by listing-readiness in the same
  update as viviaReady and viviaMissing. It shows on the فيفيا tab before الناقص, on لوحة الحالة cards and in جاهزية
  فيفيا and عروض ناقصها حاجة لفيفيا. The first readiness run after an upgrade fills every existing listing.

## How to get to it (user POV)

- Open a buyer or seller (الناس, a row), tab العميل: ناقص للمرحلة shows a chip per missing item.
- Open a listing, tab فيفيا: تقدم فيفيا shows the percentage.

## Steps

`stage-gaps-lacks`, `stage-gaps-fills`, `stage-gaps-lost-and-none`, `listing-progress`, `stage-gaps-chips-on-page`,
`cleanup-stage-gaps`. `--only sign-in,stage-gaps-lacks,stage-gaps-fills,stage-gaps-lost-and-none,listing-progress,stage-gaps-chips-on-page,cleanup-stage-gaps`.

- **Lacks.** A buyer at مؤهل with a phone and a source lacks الميزانية, جاهزية الفلوس and طلب within 60 s of the stage edit.
- **Fills.** A wish, its budget (on the wish) and the money each take their item off; the nightly run then writes nothing.
- **Lost and none.** ضاع needs only the reason; a person on neither board has nothing missing.
- **Progress.** A probe listing's viviaProgress is (16 - missing) / 16; the first readiness run may write every listing (after an upgrade), a second writes nothing.
- **Chips.** The العميل tab shows ناقص جاهزية الفلوس and not ناقص الميزانية.

## Gotchas

- A person made through the API has no stage edit to trigger a run; the steps set the stage in a second write, the way
  Twenty's own New does.
