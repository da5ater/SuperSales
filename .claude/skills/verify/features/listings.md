# Listings (the Desouk market)

The `alameen` Twenty app (`packages/twenty-apps/alameen`) gives every workspace four objects with Arabic labels: العقارات (Property, the real flat entered once), الظهورات (Sighting, each time the market showed it, with a price), العروض (Listing, our own offer on it) and المناطق (Area). A Property's sightings are its price history. Steps live in `listings.mjs`.

## Sub-features

- `menu` side menu items العروض، العقارات، الظهورات، المناطق above Twenty's own.
- `property` a Property with its area, finishing and papers; the four proofs are its licence status, three meter flags, lift and ready-to-move-in.
- `price-history` the سجل الأسعار tab on a Property page: its sightings newest first with price, unit and source. Add New there creates a Sighting of that Property.
- `listing` status متاح by default, last confirmed and listed-since shown relative; asking price changes appear in the النشاط tab with the old and new price. البيع ولا الإيجار (بيع by default) decides whether the prices are the total or per month; صافي للمالك and ورقة العمولة اتمضت يوم sit with the prices.
- `papers-and-estimate` on a Property: the papers we checked (when, who, which) right under الترخيص; a GPS pin as خط العرض and خط الطول; حالته في السوق and our free price check (تقديرنا, اتقدر يوم) with the market fields. The record pages order their fields through the بيانات العقار and بيانات العرض views.
- `four-proofs-view` saved view الضمانات الأربعة on العقارات: licence رخصة, خالصة التصالح or حيز عمراني; all three meters; lift شغال; ready to move in.
- `orphans` views ظهورات من غير عقار and عروض من غير عقار.
- `person-tab` an العقارات tab on a Person page with the sightings they posted and the listings they own.
- `area-price` the nightly job area-price-rollup (cron logic function, 23:00 UTC): each Area's متوسط سعر المتر is the median sale price per m² of its sightings in the last 180 days (إجمالي ÷ المساحة, للمتر as is, للقيراط ÷ 175; rent never counts); each Property's سعر السوق التقديري is that median × its size; each sale Listing's فرق عن السوق % is its asking price against that estimate. The view أعلى من السوق on العروض lists sale listings more than 20% above it. All three fields are written only by the job.
- `freshness` the daily job listing-freshness (04:00 UTC) on sale listings, by the age of آخر تأكيد: at 30 days a call task (اتصل بالمالك وأكد العرض, linked to the listing and its owner) and status محتاج تأكيد; at 37 days an escalation task (العرض لسه مش متأكد); at 44 days اتسحب. محجوز, اتباع and اتسحب never move; rent listings are never touched.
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
- **Area price.** `area-price-rollup`: through the API an Area, a 100 m² Property in it, sale sightings of 2,000,000 total, 30,000 per m² and 3,500,000 per qirat, a rent sighting of 9,000,000 and a sale sighting from 200 days ago (either would move the median if counted), and a sale Listing asking 2,600,000. Runs the job now (`executeOneLogicFunction` as Apple); the API reads median 20,000, estimate 2,000,000, gap 30; after a reload the Area, Property and Listing pages show 20k, 2m and 30, and أعلى من السوق lists the Listing. A second run must write 0 rows and leave the three values as they were.
- **Freshness.** `listing-freshness`: through the API sale listings last confirmed 31 days ago (متاح), 38 and 45 days ago (محتاج تأكيد), and a rent listing 31 days ago. Runs the job now: the first turns محتاج تأكيد with one call task, the second keeps its status with one escalation task, the third is اتسحب with no task, the rent one is untouched. After a reload the first one's page shows محتاج تأكيد and its call task under المهام. A second run must write 0 rows, and each listing keeps its status and its tasks.
- **Boundary.** `workspace-boundary`: GraphQL as Apple finds the probe Property once; as YCombinator the same query (on the same objects) finds none. Keys come from `alameen/dev/workspace-key.sh`.
- **Cleanup.** `cleanup-listings`: soft-deletes the probes through the API, the jobs' probes and their tasks included; each list page reloaded no longer shows them. After a failed step `verify.mjs` removes the probes anyway.

## Gotchas

- Twenty mounts a field's editor on hover: click a side-panel field only after the pointer rests on it (`clickField` in `listings.mjs`). Select options are in `role=listbox`.
- Twenty's own UI strings (New, Add New, Filter, True) stay English for a user whose locale is English; every label of our objects is Arabic whatever the locale.
- Names mix Arabic and digits, so they render with the digits on the left; that is Twenty's rendering, not ours.
- A job's result reaches the UI only after it runs: on the dev stack wait for its cron or run it now (SKILL.md, "The app's jobs"). The verify steps run it now.
- A changed app needs a version bump in `packages/twenty-apps/alameen/package.json`; `app.sh` refuses to republish the same version with different content.
