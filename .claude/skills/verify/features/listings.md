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
- `boundary` records stay in their workspace (each workspace is its own Postgres schema).

## How to get to it (user POV)

- Sign in, choose العقارات in the left menu, "New عقار" (top right), type the name, Enter. Set المنطقة with the pencil on its card, other fields by clicking their value.
- Open the Property (Open in the side panel): the سجل الأسعار tab lists its sightings; Add New adds one, then set السعر in its side panel.
- العروض, "New عرض", name, then pick العقار on its card.
- On العقارات, click the view name (كل العقارات) and pick الضمانات الأربعة.

## Driving it with verify.mjs

Preconditions: `up.sh` finished (it runs `alameen/dev/app.sh`), `verify.mjs --doctor` exits 0 (it runs `app.sh --check`).

- **Menu and labels.** `open-listings`: the four menu items, then العروض; after a reload the headers الحالة, السعر المطلوب, آخر تأكيد, معروض من.
- **Property.** `create-property`: an Area, then a Property in it with لوكس, خالصة التصالح, lift شغال and the four flags; after a reload the record page shows each value.
- **Price history.** `add-sightings`: two Sightings from the Property's سجل الأسعار tab at 3,000,000 and 5,000,000; after a reload both rows show 3m and 5m.
- **Listing.** `create-listing`: a Listing linked to the Property; after a reload its page shows the Property and status متاح.
- **Rent and papers.** `listing-rent-and-papers`: in the side panel the probe Listing becomes إيجار, and the probe Property gets راجعنا الورق يوم (today, from the date picker) and الورق اللي شفناه عقد مسجل and رخصة; after a reload both record pages show them, and the API reads RENT, today and the two keys.
- **Four proofs.** `four-proofs-view`: the view lists the Property after a reload; set its lift to عطلان and it is gone from the view after a reload.
- **Licence boundary.** `four-proofs-inside-licence`: two Properties made through the API with the other three proofs, one داخل الرخصة and one خالصة التصالح; after a reload the view lists the second and not the first.
- **Boundary.** `workspace-boundary`: GraphQL as Apple finds the probe Property once; as YCombinator the same query (on the same objects) finds none. Keys come from `alameen/dev/workspace-key.sh`.
- **Cleanup.** `cleanup-listings`: soft-deletes the probes through the API; each list page reloaded no longer shows them. After a failed step `verify.mjs` removes the probes anyway.

## Gotchas

- Twenty mounts a field's editor on hover: click a side-panel field only after the pointer rests on it (`clickField` in `listings.mjs`). Select options are in `role=listbox`.
- Twenty's own UI strings (New, Add New, Filter, True) stay English for a user whose locale is English; every label of our objects is Arabic whatever the locale.
- Names mix Arabic and digits, so they render with the digits on the left; that is Twenty's rendering, not ours.
- A changed app needs a version bump in `packages/twenty-apps/alameen/package.json`; `app.sh` refuses to republish the same version with different content.
