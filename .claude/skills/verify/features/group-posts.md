# Groups (الجروبات)

B15 slice 1 (#77) of the `alameen` app: posts from the Facebook groups come in through an HTTP route, group-sort sorts them (the AI provider when its three settings are filled, the local rules otherwise), and a request becomes a Wish with no buyer and a nudge with a drafted reply on اليوم. Steps live in `group-posts.mjs`.

## Sub-features

- `ingest` `POST /s/group-posts` with `{ group: { link, name? }, posts: [{ postId, text, postedAt?, authorLink? }] }` (up to 500). The group is made once under an id from its link (or the group someone made by hand with that link); each post once under an id from Facebook's post id. Answers `{ created, skipped }` (with `groupTrashed: true` and nothing kept when the group is only in the trash), or `{ error }` for a body it refuses (no link, a post id that is not one, no text). The only poster data kept is the profile link (#49).
- `sort` group-sort, every 5 minutes at minute 2, also run on demand with `{ now?, limit? }`: at most 50 unsorted posts, oldest first, labelled طلب, عرض, سمسار or كلام تاني, with what was read (اللي اتفهم منه), اتفرز بإيه (`rules` or `llm:<model>`) and when. A budget outside 1,000 to 10,000,000,000 EGP is dropped. Each post is sorted and written on its own: one that fails stays unsorted with مرات الفرز اللي فشلت and سبب فشل الفرز, is counted as `failed`, and its third failure labels it كلام تاني with اتفرز بإيه `failed`. A model is sent at most 2,000 characters of the post, between delimiters, as data.
- `wish` a request that names something to look for becomes a Wish (شغال, no buyer, notes the post's link) with WishArea rows for the areas it names, ids from the post id. The CRM's `wish.created` reports it; the groups module has no event of its own.
- `reply` every request gets نوع الرد (رقم سمسار when it asks for a broker, عندنا مطابق with matches, مفيش مطابق without), أقرب العروض (up to 3, from the live listings and sightings), الكود G-xxxxxxxx and الرد المقترح with `https://wa.me/<WHATSAPP_NUMBER>?text=كود G-xxxxxxxx`. الرد is مستني رد, or مش محتاج when the group's نرد إزاي is متردش.
- `today` each مستني رد request is a طلب من جروب row: the group and the wish, the matches with each offer's name isolated (or مفيش مطابق دلوقتي) and the post's link, the budget as its money, due two hours after the post. انسخ الكلام copies the draft; رديت (guarded on مستني رد) marks it اترد.

## How to get to it (user POV)

- Mohamed: اليوم, the طلب من جروب row: انسخ الكلام, send it to the poster, then رديت. تعديل opens the post (بوستات الجروبات in the menu lists them all; its page links the group and the wish).
- Plugging the AI in: Settings, Applications, عقارات الأمين: AI_BASE_URL, AI_API_KEY, AI_MODEL. WHATSAPP_NUMBER puts the link in every draft.
- Measuring a model first: `AI_BASE_URL=… AI_API_KEY=… AI_MODEL=… yarn groups:eval` in the app folder.

## Driving it with verify.mjs

Preconditions: `up.sh` finished. The steps send the app's own test set (`src/groups/test-posts.json`, 51 invented posts) with post ids stamped per run, set AI_BASE_URL empty (the rules sort) and WHATSAPP_NUMBER to a sample, and cleanup puts both back.

- **Ingest.** `group-posts-ingest`: the set in one body creates 51 and skips 0; the same body again creates 0 and skips 51; one group, رسايل بس, بنتابعه; a post id with spaces is refused.
- **Request.** `group-sort-request`: group-sort (rules, nothing failed) makes the land-for-5-million post a طلب with a wish: no buyer, شغال, budget 5,000,000, area شارع الجيش; its nudge is in the server's queue with the draft as its copy and the group's name in the line, the draft has the wa.me link; a listing post is عرض with no wish and الرد مش محتاج; the row shows on اليوم.
- **Broker.** `group-sort-broker`: the broker-number post has نوع الرد رقم سمسار, no wish, a G-XXXXXXXX code and the wa.me link carrying it.
- **Replied.** `group-nudge-replied`: رديت through the queue route answers ok, الرد reads اترد, the key is gone from the whole queue and from اليوم, and a second رديت answers not ok.
- **Cleanup.** `cleanup-group-posts`: destroys the run's posts, wishes, wish areas and group, removes their events and marks, restores the variables.
