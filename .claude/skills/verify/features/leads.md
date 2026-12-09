# Leads (buyers, sellers, wishes, matches)

A Person carries a buyer stage and a seller stage (either, both or none), where they came from (جه منين), how serious they are (الجدية), a follow-up date and, when lost, why. A buyer's Wish (طلب) says what they want: sale or rent, property types (none means any), several areas (WishArea rows), a budget, cash or installments. Every five minutes the job match-recent pairs what changed in the last 15 minutes (listings, sightings, wishes and their areas) with the other side and creates a Match (مطابقة) for each pair that fits; match-nightly (03:45) runs every active wish against every live offer. Steps live in `leads.mjs`.

## Sub-features

- `boards` saved kanban views on الناس: المشترين by buyer stage (اتواصل … صفقة، ضاع) and البايعين by seller stage (اتواصل … اتعرض، ضاع). Each lists only people with that stage; cards show الجدية, جه منين, المتابعة الجاية and phones. New under a column makes a person at that stage.
- `person-tab` the العميل tab on a Person page: the lead fields (stages, source, seriousness, follow-up, lost reason, السعر اللي عايزه for a seller), their wishes and their matches.
- `wish` الطلبات in the menu (كل الطلبات); a Wish page with its buyer, areas and matches. An area row added from the Wish page is named after its area by the next match run.
- `match` a Match links wish, buyer and the listing or sighting. Fit: في الميزانية (budget min to max), فوق الميزانية (up to 10% over), السعر مش معروف (no price). Below the minimum, another deal type, another area, a type the wish leaves out, a non-live offer (listing not متاح, sighting older than 30 days), the buyer's own offer, a lost buyer or a wish not شغال: no match. Installments against a listing need its down payment within the wish's maximum and enough years; sightings and rent skip that check. A sighting priced per m² counts as price × size. A Match is made once per wish and offer (fixed id): later price edits do not add one, and a trashed one stays trashed. One run creates at most 1,000; the rest come on later runs.
- `today` two sections on اليوم: مطابقات جديدة (status جديدة, newest first) and متابعات النهارده (follow-up due today or earlier, buyer and seller stage not ضاع).

## How to get to it (user POV)

- الناس, the view picker (top left), المشترين or البايعين. New under a column adds a person there; a stage changes on the card or on the person's العميل tab.
- الطلبات, "New طلب", type a name, Enter, pick المشتري on its card; Open, then add areas and the budget.
- A new matching listing or post shows under مطابقات جديدة on اليوم within five minutes.

## Driving it with verify.mjs

- **Buyers' board.** `leads-buyers-board`: المشترين shows its first four columns in order; New under اتواصل makes a probe buyer, which sits in اتواصل after a reload; the API reads STARTED.
- **Stage move.** `leads-stage-move`: on the buyer's العميل tab choose مؤهل; after a reload the page shows it, the board has the card under مؤهل, the API reads QUALIFIED.
- **Sellers' board.** `leads-sellers-board`: a seller made through the API at اتكلمنا shows in that column on البايعين and not on المشترين; the buyer shows on المشترين only.
- **Wish.** `wish-with-areas`: "Create new طلب" from الطلبات, buyer picked on the card; budget and one area through the API; match-recent names the area row; after a reload the Wish page shows the buyer and the area by name.
- **Auto match.** `wish-auto-match`: a listing at 1.9M in the wish's area gives one في الميزانية Match, shown on اليوم; a price edit adds none; a trashed Match stays trashed after another edit and run, and leaves اليوم.
- **No match.** `wish-no-match`: a control listing matches once; a rent listing and a listing in another area match nothing.
- **Sightings.** `sighting-match`: a post at 15,000 per m² on a 120 m² flat gives a في الميزانية Match with only the sighting set; one at 2.15M gives فوق الميزانية.
- **Follow-ups.** `today-follow-ups`: the probe buyer and seller, due yesterday, show under متابعات النهارده; the buyer, once ضاع, is gone after a reload.
- **Cleanup.** `cleanup-leads`: probes, their wish, areas and matches destroyed; the sample buyer still shows on اليوم, the probe seller and probe matches do not.

Every step runs match-recent with `executeOneLogicFunction` rather than waiting for its cron.
