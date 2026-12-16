# Realtor line (خط الوسطاء)

B18 slice 1 (#90) of the `alameen` app, the ask side: a realtor of ours (سمسار؟ = وسيط معانا) texts the realtor line's WhatsApp number and the CRM answers through four read-only tools; every answer is a `realtor.asked` event. Steps live in `realtor-line.mjs`.

## Sub-features

- `webhook` `POST /s/realtor-line`, public (no Twenty token): a body whose `x-hub-signature-256` is not WA_APP_SECRET's HMAC of the raw bytes does nothing. Only messages to WA_REALTOR_PHONE_NUMBER_ID from a phone of exactly one live وسيط معانا get a reply.
- `listings` عروض: open listings by type, area, rooms, deal and price, cheapest first, 5 at most, each linked under APP_URL. The owner's name and phone only on the asker's own listings (جابه).
- `wishes` طلبات: active wishes by type, area and budget, never their buyer.
- `price` سعر المتر في شارع: the street's p25 to p75 from 3 or more open sale listings, else the area's median, else مفيش داتا كفاية.
- `mine` عروضي: his listings with status, days, opens, viewings, questions.
- `retry` the event's id comes from the WhatsApp message id: a retry of one message sends nothing and writes nothing.
- `challenge` `GET /s/realtor-line` answers `hub.challenge` for WA_VERIFY_TOKEN only.

## How to get to it (user POV)

- A realtor: WhatsApp the line's number, e.g. "عندنا شقة ٣ أوض تحت ٢ مليون؟". Anything else gets a short help.
- Mohamed: الأحداث lists the questions (module realtor; not in النبض). Keys: Settings, Applications, عقارات الأمين, the WA_* variables and APP_URL (README, "Realtor line (B18)").

## Driving it with verify.mjs

Preconditions: `up.sh` finished. The steps start a stand-in Graph API on 127.0.0.1, set the six variables to it (cleanup puts them back) and make probe rows stamped with the run: an area, realtors Ali and Badr (+201099990080, +201099990081), an owner and a buyer (…82, …83), two 3-room flats at 1,001 and 1,002 EGP (one per realtor) and one at 2,500,000, and an active wish in the area.

- **Listings.** `realtor-line-listings`: the done-when question from Ali answers 1; the fake got one reply to Ali with the token; both cheap flats are linked, the dear one is not, the owner shows on Ali's flat and nothing of the owner on Badr's.
- **Wishes.** `realtor-line-wishes`: Badr asks for wishes in the probe area; the reply has a طلب شغال line, the event lists the wish, and neither holds the buyer's name, phone or its last four digits.
- **Replay and forgery.** `realtor-line-replay-and-forgery`: the same message id again answers 0, sends nothing, leaves one event; a body signed with another secret answers `ok: false`, sends nothing, writes nothing.
- **Challenge.** `realtor-line-challenge`: the GET returns 4242 for the verify token and not for another.
- **Cleanup.** `cleanup-realtor-line`: destroys the probe rows, their matches and every event about them, restores the variables and closes the fake.
