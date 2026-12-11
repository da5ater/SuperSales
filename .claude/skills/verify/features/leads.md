# Leads (buyers, sellers, wishes, matches)

A Person carries a buyer stage and a seller stage (either, both or none), where they came from (جه منين), how serious they are (الجدية), a follow-up date and, when lost, why. A buyer's Wish (طلب) says what they want: sale or rent, property types (none means any), several areas (WishArea rows), a budget, cash or installments. Every five minutes the job match-recent pairs what changed in the last 15 minutes (listings, sightings and their properties; wishes, their areas and their buyers) with the other side and creates a Match (مطابقة) for each pair that fits; match-nightly (03:47) runs every active wish against every live offer. Steps live in `leads.mjs`.

## Sub-features

- `boards` saved kanban views on الناس: المشترين by buyer stage (اتواصل … صفقة، ضاع) and البايعين by seller stage (اتواصل … اتعرض، ضاع). Each lists only people with that stage (its no-stage column is hidden, so there is no filter chip); cards show الجدية, جه منين, المتابعة الجاية, المعاد المحجوز and phones. New under a column makes a person at that stage.
- `person-tab` the العميل tab on a Person page: the lead fields (stages, source, seriousness, follow-up, lost reason, السعر اللي عايزه for a seller), their wishes and their matches.
- `wish` الطلبات in the menu (كل الطلبات); a Wish page with its buyer, areas and matches. An area row added from the Wish page is named after its area by the next match run.
- `match` a Match links wish, buyer and the listing or sighting. Fit: في الميزانية (budget min to max), فوق الميزانية (up to 10% over), السعر مش معروف (no price), بعملة تانية (priced in another currency; a wish whose budget is in another currency matches nothing). Below the minimum, another deal type, another area, a type the wish leaves out, a non-live offer (listing not متاح, sighting older than 30 days), the buyer's own offer, a lost buyer or a wish not شغال: no match. Installments against a listing need its down payment within the wish's maximum and enough years; sightings and rent skip that check. A sighting priced per m² counts as price × size, per qirat as price ÷ 175 × size. A Match is made once per wish and offer (fixed id): later price edits do not add one. Dismissing is status اتشالت; a deleted (trashed) Match comes back out of the trash as اتشالت on the next run, so Twenty's trash purge never lets the pair match again. Buyers are served in turn, 1,000 Matches a batch, up to 5,000 a night and 1,000 a five-minute run; the rest (`deferred` in the run's summary) come on later runs.
- `today` two kinds of decision in القرارات on اليوم (features/decisions.md): `match.new` (status جديدة) and `followUp.due` (follow-up due today or earlier, buyer and seller stage not ضاع).

## How to get to it (user POV)

- الناس, the view picker (top left), المشترين or البايعين. New under a column adds a person there; a stage changes on the card or on the person's العميل tab.
- الطلبات, "New طلب", type a name, Enter, pick المشتري on its card; Open, then add areas and the budget.
- A new matching listing or post shows as a مطابقة جديدة decision in القرارات on اليوم within five minutes.

## Driving it with verify.mjs

- **Buyers' board.** `leads-buyers-board`: المشترين shows its first four columns in order and no NotEmpty filter chip; New under اتواصل makes a probe buyer, which sits in اتواصل after a reload; the API reads STARTED.
- **Stage move.** `leads-stage-move`: on the buyer's العميل tab choose مؤهل; after a reload the page shows it, the board has the card under مؤهل, the API reads QUALIFIED.
- **Sellers' board.** `leads-sellers-board`: a seller made through the API at اتكلمنا shows in that column on البايعين and not on المشترين; the buyer shows on المشترين only.
- **Wish.** `wish-with-areas`: "Create new طلب" from الطلبات, buyer picked on the card; budget and one area through the API; match-recent names the area row; after a reload the Wish page shows the buyer and the area by name.
- **Auto match.** `wish-auto-match`: a listing at 1.9M in the wish's area gives one في الميزانية Match, shown on اليوم; a price edit adds none; a trashed Match is back out of the trash as اتشالت after another edit and run, still one, and not on اليوم.
- **No match.** `wish-no-match`: a control listing matches once; a rent listing and a listing in another area match nothing.
- **Sightings.** `sighting-match`: a post at 15,000 per m² on a 120 m² flat gives a في الميزانية Match with only the sighting set; one at 2.15M gives فوق الميزانية; one at 2,625,000 a qirat gives في الميزانية (1.8M); one in USD gives بعملة تانية.
- **Window edge.** `match-lookback-edge`: match-recent with its clock (`payload.now`) set so a new listing is exactly 15 minutes old sees one changed offer and matches it; a millisecond later it sees no change.
- **Nightly.** `match-nightly`: a post seen 40 days ago matches nothing today; match-nightly with its clock at the day after the post creates its Match and defers nothing.
- **Lost buyer.** `match-lost-buyer`: a listing made while the buyer is ضاع gets no Match; back at مؤهل, match-recent with a window that starts after the listing sees the buyer change and matches it.
- **Property moved.** `match-property-moved`: a listing on a شارع الجيش property does not match; once the property moves to وسط البلد, match-recent with a window that starts after the listing sees the property change and matches it.
- **Follow-ups.** `queue-follow-ups`: the probe buyer and seller, due yesterday, are follow-up decisions in القرارات; the buyer, once ضاع, is gone after a reload.
- **Cleanup.** `cleanup-leads`: probes (wish and offers first, then their areas and matches) trashed, and their events and their Matches' events with them; the sample buyer still shows on اليوم, the probe seller and probe matches do not; after one more match run the sample wish has the same live Matches it had before the steps.

Every step runs match-recent with `executeOneLogicFunction` rather than waiting for its cron.

## Lead lifecycle (B6c: #56, #57, #58, #61)

A lead's booked time, the reminder chain when it goes quiet, objections and lost reasons that can be counted, and the first-reply time. The job lead-lifecycle runs daily at 06:15 worker time. Steps live in `lead-lifecycle.mjs`.

- `booked` المعاد المحجوز (bookedAt) on the العميل tab and the boards' cards: a buyer's booked call or a seller's booked shoot. المواعيد on الناس lists today's and later ones, nearest first. Today's show as معاد النهارده in القرارات (no approve).
- `chain` a buyer or seller quiet since the period started (person made, last contact, or a past follow-up or booked time) gets عميل ساكت (LEAD_NUDGE), then لسه ساكت (LEAD_ESCALATION), then نقفله ضاع؟ (LEAD_CLOSE), each a number of days after the one before (`CHAIN` in `src/jobs/lead-lifecycle.ts`: 1 to 3, then 2 to 4, then 7 to 14 by stage). Contact is a call that is not مردش or رقم غلط, or a question the lead asked. A follow-up or booked time in the future pauses it. A new contact or a stage move ends the period: its open tasks go DONE. The job never writes a stage; ضاع is the person's answer to the close task. SPAM stops everything, follow-ups included. Tasks go to LEAD_ASSIGNEE_EMAIL (the seed sets Mohamed); they show on تذكيرات العملاء (المهام), on the person's المهام, and in القرارات (كلمته logs a Call and closes the task).
- `objections` اعتراضات سمعناها on a Call (a multi-select with the lost reasons' keys), on the call page and in كل المكالمات; اعتراضات on المكالمات lists calls with any. ضاعوا ليه on الناس is a kanban by lost reason whose column headers count them. The objections chart is made once by hand in Twenty's Dashboards: a bar chart on Calls grouped by اعتراضات سمعناها, which Twenty's group-by splits into its values (no job).
- `first-reply` كلمنا إمتى (firstMessageAt), أول رد مننا (firstReplyAt: the job fills it from our first call of any outcome while it is empty) and سرعة أول رد (في ٥ دقايق up to 5:00, متأخر, مفيش رد). Measured for inbound leads only (not احنا كلمناه), created since 2026-12-10 or with كلمنا إمتى filled. سرعة الرد on الناس is a kanban by it. Known limit: سرعة أول رد is the job's; a hand edit or a drag on the kanban is overwritten by the next run.
- `events` crm.lead.reminded (one per step per period, in the step's words) and crm.lead.first_reply (once per person).

### How to get to it (user POV)

- A person's page, العميل tab: المعاد المحجوز, كلمنا إمتى, أول رد مننا, سرعة أول رد. الناس, the view picker: المواعيد, سرعة الرد, ضاعوا ليه. المهام, the view picker: تذكيرات العملاء. المكالمات, the view picker: اعتراضات. اليوم: the reminders and today's bookings.

### Driving it with verify.mjs

Every job run is at the real clock; time passing is the probes' own dates moved back (person createdAt, a call's calledAt, a task's createdAt).

- **Booked time.** `lead-booked-at`: tomorrow 11:00 typed on a probe buyer's العميل tab is on the server and on the page after a reload, on المواعيد and on its المشترين card.
- **Nudge.** `lead-chain-nudge`: a buyer at اتواصل made 2 days and a minute ago gets one LEAD_NUDGE, targeting them, assigned to Mohamed, on تذكيرات العملاء and in الأحداث after a reload; a second run writes all zeros.
- **Escalate and close.** `lead-chain-escalate-close`: with the nudge 3 days old the escalation comes, with that 7 days old the close task; three events; the API still reads STARTED and no lost reason.
- **A call resets.** `lead-chain-call-resets`: a call logged from the person's مكالماته card with outcome مهتم marks the three tasks DONE and makes none; with the call 2 days old a new nudge comes, with a new id.
- **No answer.** `lead-chain-no-answer`: a مردش call does not reset: the escalation still comes.
- **Paused.** `lead-chain-paused`: a follow-up or booked time tomorrow means no task; moved into the past, the nudge comes and its event counts the silent days from it (2 and 1, reason missedBooking).
- **Reasons.** `lead-chain-qualified`: a مؤهل buyer gets مؤهل ومفيش مكالمة محجوزة, a seller at اتواصل بايع وقف في النص.
- **Closed by the person.** `lead-chain-closed-by-person`: ضاع and اختفى set on the العميل tab settle the close task; a SPAM lead gets none; a second run writes zeros.
- **Objections.** `call-objections`: مش عايز وسيط and رفض العمولة picked on a Call page stay after a reload, the API reads both, the call is on اعتراضات; a lead lost for الميزانية قليلة adds one to that count and sits in that column of ضاعوا ليه.
- **First reply.** `first-reply`: a reply 3 minutes after the message is في ٥ دقايق with one event, 20 minutes is متأخر, a typed first reply stays, احنا كلمناه is not measured; سرعة الرد shows the first two in their columns; a second run writes zeros.
- **Scale.** `lead-lifecycle-scale`: `jobs-at-scale.mjs lead-create` (250 silent buyers, waits for their created events), two runs: the first writes 250 tasks and 250 targets in creates of 200, the second writes zeros; the worker's RSS before and at peak is printed; `lead-remove` destroys them.
- **Cleanup.** `cleanup-lead-lifecycle`: the probes, their calls, tasks and events are trashed; no probe or probe task is left live, and other people's open lead tasks are as they were after the first run.

`--only sign-in,lead-booked-at,lead-chain-nudge,lead-chain-escalate-close,lead-chain-call-resets,lead-chain-no-answer,lead-chain-paused,lead-chain-qualified,lead-chain-closed-by-person,call-objections,first-reply,lead-lifecycle-scale,cleanup-lead-lifecycle`.
