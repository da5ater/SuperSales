# Desouk sample (B7, #37)

A sample market big and messy enough to test every module on (ruling #8 of #1). `alameen/dev/desouq-sample.mjs`
holds it and `seed.mjs` loads it with the small sample, by fixed ids (`sampleId('desouq', …)`), only where no row
with that id exists, live or in the trash, so a rerun creates nothing. Made-up names ending in (عينة), phones
+2010999900 20-49 (people) and 90-91 (offices), no real people.

## What it holds

- 7 areas around Desouk (city, two villages, Kafr El-Sheikh city), 2 offices, 30 people: 4 outside brokers (one
  phone each on posts of many properties), 12 owners and 12 buyers across every seller and buyer stage, a neighbour
  who referred a buyer, and one person on both boards.
- 40 properties, 25 listings (19 sale, 6 rent; one reserved, one sold, one with installments; 5 last confirmed
  33 to 60 days ago), 70 sightings.
- The messy cases: one flat posted in 3 Facebook groups by 2 offices' brokers at 3 prices; a house whose price
  climbs 3M → 3.5M → 4.5M → 5M over two months; a "للبيع السريع" drop from 2.4M to 1.9M; one land as a sign and
  per m² at another office.
- 10 wishes (17 wish areas): 8 match a listing or a fresh sighting, a factory and a village rent match nothing.
- 4 viewings (done, no-show, booked tomorrow, cancelled), 3 deals: a closed sale where the buyer paid part of
  their commission and the seller none, a signed contract with nothing paid, a rent with only a deposit in.

The sample's own items in القرارات (about 65: new matches, listings Vivia can't sell yet, owner calls, brokers)
would fill the page's top 50, so `seed.mjs` snoozes each for ten years, as if someone had looked at it, on every
run; the rows stay. Sample listings are dated to the day they were listed, so the 48-hour جديد strip stays empty.

## How to get to it (user POV)

Any page of عقارات الأمين after `up.sh`: العقارات, العروض (the stale ones in عروض محتاجة تأكيد, with a call task
), السماسرة (the four brokers, HIGH), a buyer's مطابقات, الصفقات.

## Driving it with verify.mjs

- **Loads once.** `desouq-seed-twice`: runs `seed.mjs` twice; the second run creates nothing and no object's
  total changes; every sample listing, sighting, person and property is live.
- **Stale.** `desouq-stale-flagged`: after listing-freshness the 5 stale listings read محتاج تأكيد (or اتسحب on a
  stack older than two weeks) and each has a call task.
- **Matches.** `desouq-auto-match`: after match-nightly each of the 8 matching wishes has a Match, the 2 others none.
- **Brokers.** `desouq-brokers`: after broker-nightly the 4 brokers read HIGH.
- **In the app.** `desouq-in-app`: the climbing house's page opens and shows its name after a reload.
