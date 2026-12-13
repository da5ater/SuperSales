# Listings (the Desouk market)

The `alameen` Twenty app (`packages/twenty-apps/alameen`) gives every workspace four objects with Arabic labels: العقارات (Property, the real flat entered once), الظهورات (Sighting, each time the market showed it, with a price), العروض (Listing, our own offer on it) and المناطق (Area). A Property's sightings are its price history. Steps live in `listings.mjs`.

## Sub-features

- `menu` side menu items العروض، العقارات، الظهورات، المناطق above Twenty's own.
- `property` a Property with its area, finishing and papers; the four proofs are its licence status, three meter flags, lift and ready-to-move-in.
- `price-history` the سجل الأسعار tab on a Property page (its fields sit in the tabs العقار, الورق, السعر and كمان since B16): its sightings newest first with price, unit and source. Add New there creates a Sighting of that Property.
- `listing` status متاح by default, last confirmed and listed-since shown relative; asking price changes appear in the النشاط tab with the old and new price. البيع ولا الإيجار (بيع by default) decides whether the prices are the total or per month; صافي للمالك and ورقة العمولة اتمضت يوم sit with the prices.
- `papers-and-estimate` on a Property: the papers we checked (when, who, which) right under الترخيص; a GPS pin as خط العرض and خط الطول; حالته في السوق and our free price check (تقديرنا, اتقدر يوم) with the market fields. The record pages order their fields through the بيانات العقار and بيانات العرض views.
- `four-proofs-view` saved view الضمانات الأربعة on العقارات: licence رخصة, خالصة التصالح or حيز عمراني; all three meters; lift شغال; ready to move in.
- `orphans` views ظهورات من غير عقار and عروض من غير عقار.
- `person-tab` an العقارات tab on a Person page with the sightings they posted and the listings they own.
- `area-price` the nightly job area-price-rollup (cron logic function, 01:00 worker local time: the desktop's own clock): each Area's متوسط سعر المتر is the median sale price per m² of its sightings in the last 180 days (إجمالي ÷ المساحة, للمتر as is, للقيراط ÷ 175; rent never counts, nor a price of 0 or less); each Property's سعر السوق التقديري is that median × its size; each sale Listing's فرق عن السوق % is its asking price against that estimate. The view أعلى من السوق on العروض lists sale listings more than 20% above it, leaving out اتباع and اتسحب. All three fields are written only by the job.
- `freshness` the daily job listing-freshness (06:00 worker local time) on sale and rent listings: 30 days after آخر تأكيد a call task (اتصل بالمالك وأكد العرض, linked to the listing and its owner) and status محتاج تأكيد; 7 days after that an escalation task (العرض لسه مش متأكد); 14 days after it اتسحب. Both count from the call task's creation, so a listing found long past 30 days still gets its two weeks. Once a listing is confirmed again (a new آخر تأكيد) or اتسحب, its open freshness tasks are marked done. محجوز, اتباع and اتسحب never move. Every status write is guarded by the status and the stale آخر تأكيد it was read with, so a listing confirmed mid-run is left alone.
- `boundary` records stay in their workspace (each workspace is its own Postgres schema).

## How to get to it (user POV)

- Sign in, choose العقارات in the left menu, "New عقار" (top right), type the name, Enter. Set المنطقة with the pencil on its card, other fields by clicking their value.
- Open the Property (Open in the side panel): the سجل الأسعار tab lists its sightings; Add New adds one, then set السعر in its side panel.
- العروض, "New عرض", name, then pick العقار on its card.
- On العقارات, click the view name (كل العقارات) and pick الضمانات الأربعة.
- The jobs run on their own. Their results: متوسط سعر المتر on an Area, سعر السوق التقديري on a Property, فرق عن السوق % on a Listing; on العروض the view أعلى من السوق; a stale listing reads محتاج تأكيد with its call task under المهام and in Tasks.

## Driving it with verify.mjs

Preconditions: `up.sh` finished (it runs `alameen/dev/app.sh`), `verify.mjs --doctor` exits 0 (it runs `app.sh --check`).

- **Menu and labels.** `open-listings`: the four menu items, then العروض; after a reload the headers الحالة, السعر المطلوب, آخر تأكيد, معروض من.
- **Property.** `create-property`: an Area, then a Property in it with لوكس, خالصة التصالح, lift شغال and the four flags; after a reload the record page shows each value.
- **Price history.** `add-sightings`: two Sightings from the Property's سجل الأسعار tab at 3,000,000 and 5,000,000; after a reload both rows show 3m and 5m.
- **Listing.** `create-listing`: a Listing linked to the Property; after a reload its page shows the Property and status متاح.
- **Rent and papers.** `listing-rent-and-papers`: in the side panel the probe Listing becomes إيجار, and the probe Property gets راجعنا الورق يوم (today, from the date picker) and الورق اللي شفناه عقد مسجل and رخصة; after a reload both record pages show them, and the API reads RENT, today and the two keys.
- **Four proofs.** `four-proofs-view`: the view lists the Property after a reload; set its lift to عطلان and it is gone from the view after a reload.
- **Licence boundary.** `four-proofs-inside-licence`: two Properties made through the API with the other three proofs, one داخل الرخصة and one خالصة التصالح; after a reload the view lists the second and not the first.
- **Area price.** `area-price-rollup`: through the API an Area, a 100 m² Property in it, sale sightings of 2,000,000 total, 30,000 per m² and 3,500,000 per qirat, a rent sighting of 9,000,000 and a sale sighting from 200 days ago (either would move the median if counted), and sale Listings asking 2,600,000 (+30%), 2,246,000 (+12.3%) and a sold one at 2,600,000. Runs the job now (`executeOneLogicFunction` in our workspace); the API reads exactly median 20,000, estimate 2,000,000 and gaps 30, 12.3 and 30; after a reload the Area, Property and Listing pages show exactly 20k, 2m, 30 and 12.3, and أعلى من السوق lists the +30% Listing and neither control. A second run must write 0 rows and leave the three values as they were.
- **Freshness.** `listing-freshness`: through the API متاح listings last confirmed 31, 45 and 60 days ago, a second one at 31 days, and a rent listing at 31 days. The first run turns all five محتاج تأكيد with one call task each (the 45- and 60-day ones are not escalated or withdrawn yet). The step then backdates the 45- and 60-day call tasks by 7 and 14 days and confirms the second 31-day listing; the second run escalates the first, withdraws the second and marks its call task done, and marks the confirmed listing's call task done. After a reload the first listing's page shows محتاج تأكيد and its call task under المهام. A third run must write 0 rows and change nothing. Cleanup finds the probe tasks through their targets, soft-deleted listings included, and fails if any is left.
- **Boundary.** `workspace-boundary`: GraphQL as عقارات الأمين finds the probe Property once; as the hidden test workspace مساحة اختبار the same query (on the same objects) finds none. Ids come from `alameen/dev/workspace-id.sh ours|test`, keys from `alameen/dev/workspace-key.sh`.
- **Cleanup.** `cleanup-listings`: soft-deletes the probes through the API, the jobs' probes and their tasks included, and their events and those of any Match made of them; each list page reloaded no longer shows them. After a failed step `verify.mjs` removes the probes anyway.

## Gotchas

- Twenty mounts a field's editor on hover: click a side-panel field only after the pointer rests on it (`clickField` in `listings.mjs`). Select options are in `role=listbox`.
- Twenty's own UI strings (New, Add New, Filter, True) stay English for a user whose locale is English; every label of our objects is Arabic whatever the locale.
- Names mix Arabic and digits, so they render with the digits on the left; that is Twenty's rendering, not ours.
- A job's result reaches the UI only after it runs: on the dev stack wait for its cron or run it now (SKILL.md, "The app's jobs"). The verify steps run it now.
- A changed app needs no version bump: on a dev stack `app.sh` publishes the next `x.y.z-dev.N` itself (`alameen/dev/app-version.mjs`). Only the release bumps `version` in `packages/twenty-apps/alameen/package.json`; the box refuses a changed app at the same version.
