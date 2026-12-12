# WhatsApp consent and lists

A Person carries وافق على واتساب يوم (the day they agreed to get our WhatsApp messages; empty means no consent on record), وافق إزاي (كتب على واتساب, في مكالمة, وش لوش, غير كده), في جروب العملاء (in the leads-only group) and في البرودكاست (on the broadcast list). A person sets all four by hand; nothing in the app sends a WhatsApp message or reads these fields yet. Steps live in `whatsapp.mjs`.

## Sub-features

- `person-tab` the four fields at the end of the العميل tab's بيانات العميل card.
- `whatsapp-view` واتساب on الناس: everyone in the group or on the broadcast list, with when and how they agreed, oldest consent first.

## How to get to it (user POV)

- A person's page, العميل tab: the four fields.
- الناس, the view picker, واتساب.

## Driving it with verify.mjs

- **Consent.** `whatsapp-consent-fields`: probe A starts with no consent and on no list (API); on its العميل tab في مكالمة, both ticks and 2026-12-01 set; the API reads CALL, true, true, 2026-12-01 and the page shows في مكالمة after a reload.
- **View.** `whatsapp-members-view`: واتساب lists A (both lists) and B (broadcast only, set through the API) after a reload, never C (no list); A taken off both lists leaves the view while B stays.
- **Cleanup.** `cleanup-whatsapp`: the probes and their events trashed; none live.
