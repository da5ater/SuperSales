# Calls and brokers

A Call (مكالمة) belongs to a Person: channel, outcome, how they felt, script, offer and funnel versions and a recording link. A Person carries بيسأل كتير, ساكن فين, يعرفنا؟, محتاج الفلوس قبل and سمسار؟ (a person's decision: سمسار, مش سمسار, وسيط معانا). From each poster's Sightings of the last 365 days (صفقة لينا and ترشيح left out) the jobs broker-recent (every 5 minutes, posters of sightings changed in the last 15 minutes, trashed ones included) and broker-nightly (03:17, everyone) write بوستات شفناها, عقارات مختلفة, جروبات and احتمال سمسار (3 different properties or more عالي, 2 متوسط, 1 ضعيف). office-nightly (03:27) writes ظهورات شفناها on each Company, the posts of its people by the same rules. A Listing gets جابه, the Person who brought it. Steps live in `brokers.mjs`.

## Sub-features

- `likelihood` derived from different properties, not posts: one flat reposted in many groups stays ضعيف; a sighting with no property counts as a post only. The jobs never write سمسار؟.
- `brokers-view` السماسرة on الناس: people marked سمسار, and undecided people at عالي. Sorted by عقارات مختلفة.
- `person-tab` the new fields on the العميل tab, and the مكالماته card.
- `calls` المكالمات in the menu between الناس and المكاتب (كل المكالمات, newest first) and a Call page with its person.
- `sourced-by` جابه on the Listing page; عروض جابها is its other side on Person.

## How to get to it (user POV)

- الناس, the view picker, السماسرة.
- A person's page, العميل tab: the fields, and مكالماته, Add New, type the summary, Enter.
- العروض, a listing, the جابه card: pick a person.

## Driving it with verify.mjs

- **Three flats.** `broker-three-properties`: probe A posts three flats in three groups; broker-recent makes A عالي with 3, 3, 3; A's row on السماسرة shows عالي and 3 after a reload; A's العميل tab shows عالي.
- **One flat reposted.** `broker-one-property-reposted`: probe B posts one flat in three groups: ضعيف, posts 3, properties 1, groups 3; not on السماسرة.
- **Two flats.** `broker-medium`: probe C: متوسط, not listed.
- **Decision kept.** `broker-decision-kept`: A set to مش سمسار on the العميل tab survives a reload, both jobs leave it (API: NOT_BROKER and still HIGH) and A leaves السماسرة; B set to سمسار joins it while still LOW.
- **Trash.** `broker-trashed-sighting`: one of A's sightings trashed, broker-nightly makes A متوسط with 2 properties and 2 posts.
- **Our deals.** `broker-our-deal`: probe D with three صفقة لينا sightings of three flats has no likelihood and no counts.
- **Idempotent.** `broker-idempotent`: broker-nightly twice in a row; the second writes 0 people.
- **Office count.** `office-listings-seen`: probe company with A (2 live posts), C (2) and D (deals of ours only) as members; office-nightly (03:27) makes ظهورات شفناها 4 (API and the record page after a reload); a second run writes 0 companies; C moved out makes it 2.
- **Role fields.** `person-role-fields`: on probe E's العميل tab بيسأل كتير on, مسافر برا, يعرفنا, وسيط معانا and محتاج الفلوس قبل 2027-03-15; after a reload the page shows them and the API reads ABROAD, WARM, OUR_REALTOR, true, 2027-03-15.
- **Call.** `call-on-person`: on A's مكالماته card Add New makes a call with A as its person; واتساب and حجز معاد chosen on the call page; A's page lists the call after a reload; the API reads WHATSAPP and BOOKED.
- **Menu.** `calls-menu`: المكالمات sits between الناس and المكاتب; كل المكالمات lists the call after a reload with Arabic headers.
- **Sourced by.** `listing-sourced-by`: جابه picked on a probe listing shows probe E after a reload; the API reads sourcedById.
- **Cleanup.** `cleanup-brokers`: probes (calls, listing, sightings, properties, people, the probe office) trashed; none live; السماسرة no longer lists them after a reload.

Scale: `jobs-at-scale.mjs broker-create 250`, `run broker-nightly` twice (the first writes 250 in two updates, the second 0), `broker-remove`.
