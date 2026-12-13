# Call template fields

What the call template (vault `07 Calls/_Call template.md`) records, on the Call itself so Dashboards can group calls by it: بايع ولا مشتري (which script ran), جه منين (the lead's source as said on the call, the same list as the person's جه منين), المدة (دقايق), الالتزام من ١٠ (a select from ١ to ١٠), قال الجملة السحرية (a tick) and موافق على التسجيل (وافق / رفض, empty = nobody asked). نسخة الفانل, already on the Call, is now also on the lead (العميل tab) and the Deal (الصفقة section), as free text. A person fills all of them by hand; no job reads or writes them. Steps live in `call-fields.mjs`.

## Sub-features

- `call-page` the six fields in the Call page's بيانات المكالمة card, next to the part of the call they describe.
- `calls-table` the same six as columns of كل المكالمات.
- `funnel-version` نسخة الفانل on the lead's بيانات العميل card and in the Deal page's الصفقة section.

## How to get to it (user POV)

- المكالمات, open a call: the fields card.
- A person's page, العميل tab: نسخة الفانل after جه منين.
- الصفقات, open a deal: نسخة الفانل in الصفقة.

## Driving it with verify.mjs

- **Call.** `call-template-fields`: a new probe call reads every template field empty and the tick off (API); on its page مشتري, إعلان, ٨, وافق, 12 minutes and the tick set; the API reads BUYER, AD, SCORE_8, YES, 12, true; the page shows them after a reload and the call's row on كل المكالمات shows مشتري, إعلان, ٨ and وافق.
- **Funnel version.** `funnel-version-lead-deal`: a unique funnel version typed on the probe lead's العميل tab and on a probe deal's page is saved (API) and shown after a reload.
- **Cleanup.** `cleanup-call-fields`: the probe call, deal and person and their events trashed; the call not live.
