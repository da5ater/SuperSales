# Realtor line (خط الوسطاء)

B18 (#90) of the `alameen` app. Slice 1, the ask side: a realtor of ours (سمسار؟ = وسيط معانا) texts the realtor line's WhatsApp number and the CRM answers through four read-only tools; every answer is a `realtor.asked` event. Slice 2, listing intake by text: he adds a flat over several messages, one `realtor.intake` event each, and "تمام" on the summary card makes the owner, property and listing plus a `realtor.listed` event. Slice 3: photos, videos and a location pin in the same chat become internal media and the property's coordinates. Steps live in `realtor-line.mjs`.

## Sub-features

- `webhook` `POST /s/realtor-line`, public (no Twenty token): a body whose `x-hub-signature-256` is not WA_APP_SECRET's HMAC of the raw bytes does nothing. Only messages to WA_REALTOR_PHONE_NUMBER_ID from a phone of exactly one live وسيط معانا get a reply.
- `listings` عروض: open listings by type, area, rooms, deal and price, cheapest first, 5 at most, each linked under APP_URL. The owner's name and phone only on the asker's own listings (جابه).
- `wishes` طلبات: active wishes by type, area and budget, never their buyer.
- `price` سعر المتر في شارع: the street's p25 to p75 from 3 or more open sale listings, else the area's median, else مفيش داتا كفاية.
- `mine` عروضي: his listings with status, days, opens, viewings, questions.
- `retry` the event's id comes from the WhatsApp message id: a retry of one message sends nothing and writes nothing.
- `challenge` `GET /s/realtor-line` answers `hub.challenge` for WA_VERIFY_TOKEN only.
- `intake` an add phrase ("عندي شقة للبيع") opens a draft; each reply says what it got and asks the next missing fact; when complete, the summary card; "تمام" creates the owner (or links the one live person with that phone), the property and an AVAILABLE listing sourced by the realtor. No reply names the owner.
- `media` a photo, video or pin opens or joins a draft; each photo or video is fetched from Graph at once and kept as an INTERNAL media with no listing; the card counts them; "تمام" links them to the listing and its property and writes the pin's latitude and longitude on the property.
- `intake-duplicate` a complete draft that matches an open listing (area, type, size ±5%, rooms and floor; or the owner's phone) gets "هي دي نفس الشقة؟" with that listing's card and link; أيوه closes the draft, لا shows the card.

## How to get to it (user POV)

- A realtor: WhatsApp the line's number, e.g. "عندنا شقة ٣ أوض تحت ٢ مليون؟". Anything else gets a short help.
- A realtor adding a flat: "عندي شقة للبيع في المنشية ١٢٠م", then answer each question, then "تمام" on the card ("الغي" drops it).
- Mohamed: الأحداث lists the questions (module realtor; not in النبض). Keys: Settings, Applications, عقارات الأمين, the WA_* variables and APP_URL (README, "Realtor line (B18)").

## Driving it with verify.mjs

Preconditions: `up.sh` finished. The steps start a stand-in Graph API on 127.0.0.1, set the nine variables to it (the WA_* ones, APP_URL and VOICE_BASE_URL, VOICE_API_KEY, VOICE_MODEL) (cleanup puts them back) and make probe rows stamped with the run: an area, realtors Ali and Badr (+201099990080, +201099990081), an owner and a buyer (…82, …83), two 3-room flats at 1,001 and 1,002 EGP (one per realtor) and one at 2,500,000, and an active wish in the area.

- **Listings.** `realtor-line-listings`: the done-when question from Ali answers 1; the fake got one reply to Ali with the token; both cheap flats are linked, the dear one is not, the owner shows on Ali's flat and nothing of the owner on Badr's.
- **Wishes.** `realtor-line-wishes`: Badr asks for wishes in the probe area; the reply has a طلب شغال line, the event lists the wish, and neither holds the buyer's name, phone or its last four digits.
- **Replay and forgery.** `realtor-line-replay-and-forgery`: the same message id again answers 0, sends nothing, leaves one event; a body signed with another secret answers `ok: false`, sends nothing, writes nothing.
- **Challenge.** `realtor-line-challenge`: the GET returns 4242 for the verify token and not for another.
- **Intake.** `realtor-line-intake`: Ali sends a 200 m², 4-room flat in the probe area over four messages (the last carries the owner, +201099990084); the fourth reply is the summary card, "تمام" answers "نزلت العرض" with a link, and that listing is AVAILABLE, sourced by Ali, with an owner. No reply holds the owner's name, phone or its last four digits.
- **Intake duplicate.** `realtor-line-intake-duplicate`: the same four messages again get "هي دي نفس الشقة؟" linking the listing just made, with nothing of the owner; أيوه answers "عندنا بالفعل" and Ali still has three listings.
- **Media.** `realtor-line-media`: the stand-in Graph serves two 1×1 PNGs coloured by the run. A photo captioned with a 300 m², 5-room flat in the probe area opens a draft ("• صورة", then the price question); a second photo and a pin follow ("الموقع: متسجل على الخريطة"); the rest of the facts and an owner (+201099990085) bring the card with "• الصور: 2"; "تمام" links a new listing whose two media are PHOTO, INTERNAL, with a file and its property, and that property reads latitude 31.1311, longitude 30.6461.
- **Voice.** `realtor-line-voice`: the same fake serves voice notes (`audio/ogg; codecs=opus`) and stands in for speech-to-text at `/v1/audio/transcriptions`. A voice note saying a 150 m², 2-room flat in the probe area answers starting `سمعت: «…»` with the next question; text adds the rest and an owner (+201099990086); a voice note saying "تمام" answers "نزلت العرض" and that listing is AVAILABLE, sourced by Ali. Every transcription carried the voice key. A voice note the fake cannot hear answers "مسمعتش الرسالة الصوتية كويس…" and writes one asked event marked `voice: unheard` with no question.
- **Nudges.** `realtor-line-nudge`: Badr opens a 90 m² flat ("٩٠ متر": "٩٠م" reads as 90 million) in the probe area with WhatsApp timestamps two days back (08:00 UTC), so the job's own 15-minute runs never find his draft inside the 24 h window. `realtor-line-nudge` runs with `{ now }`: at +3 h it sends Badr one nudge with the area and "فاضل: السعر المطلوب كام؟"; at +3.5 h nothing (`skipped.nudged`); after his price at +4 h, +6.5 h sends the rooms question; after his rooms at +7 h, +10 h sends nothing (`skipped.cap`, two a Cairo day); +14 h (midnight in Cairo) reads nothing (`off: quiet`); +31.5 h, past the 24 h window since his last message, sends nothing (`skipped.window`). Two `realtor.nudged` events, nth 1 and 2, on that Cairo day. "الغي" closes the draft.
- **Cleanup.** `cleanup-realtor-line`: destroys the probe rows, the added owners, properties, listings and media, their matches and every event about them, restores the variables and closes the fake.
