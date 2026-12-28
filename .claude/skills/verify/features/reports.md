# Reports: الفلوس and القمع (B11 slices 1 to 4)

Two standalone pages of the alameen app, built from Twenty's chart widgets; القمع also has one live widget (النسب) for the numbers a chart cannot divide.
Steps live in `reports.mjs`.

## Sub-features

- `money` الفلوس: eight sums over Deal (العمولة الباقية, المتوقع and اتحصّل per side, العربون, نصيب المكاتب
  الشريكة, نصيب الوسطاء), a bar of what is still owed per stage, a pie of deals per collection status and a
  line of commission payments per month. Fell-through deals are excluded from every Deal widget.
- `monthly-target` الهدف الشهري on الفلوس (a front component over `POST /s/monthly-target`): this Cairo month's
  commission payments against the MONTHLY_TARGET setting (EGP a month) and the pace it needs by today; this month's
  live deals, their expected commission, booked and decided calls; and the target worked back into deals (at the
  average expected commission of a live deal), booked calls (at bookings per deal so far) and decided calls (at the
  close rate). Empty setting: the collected line alone, with a hint to set it. Under it, شهر بشهر: one row per
  Cairo month, newest first, back to the first month with a deal or a payment (at most 12): live deals agreed that
  month, their expected commission, and commission collected that month.
- `today-quota` حصة النهارده below the decisions and calls on اليوم (#74, a front component over the same `POST /s/monthly-target`):
  what this month still misses of the target and how far collected is behind or ahead of today's pace, then
  today's share of the decided and booked calls the target needs (what was left of the month's plan this morning,
  spread over the days left, today included) next to how many today (Cairo day) has. Without a target it says so;
  without history the counts show alone.
- `funnel` القمع: people per buyer stage and per seller stage (a bar each, in the select's order, empty
  stages left out), calls by outcome, all calls, viewings by status, viewings done, wishes per area and
  properties per area (bars biggest first, labelled by the area's name).
- `funnel-rates` النسب on القمع shows the visible reporting window and evidence coverage. Choose a buyer
  to follow dated records. Each buyer counts once per ordered stage pair, even after reopening. An undated
  stage cannot establish progression. Only dated buyer calls with a booking or refusal enter the call rate.
  The seller estimate still uses current stages.

- `post-report` الإعلانات والبوستات at the bottom of القمع (a front component over `POST /s/post-report`): per
  post or ad picked as a lead's جه من بوست (Person.sourcePost), how many leads came, how many we replied to (أول رد
  مننا set), how many had a viewing that took place, and how many are buyer or seller on a deal that did not fall
  through; deals first, then viewings, then leads, top 20 and a total. A post is tagged إعلان when one of its leads
  has جه منين = إعلان.

## How to get to it (user POV)

- Sign in, click الفلوس or القمع in the menu (right before Dashboards). Each page opens RTL with its widgets.
- Save a commission payment on a deal; after the next deal-money run (5 minutes) reload الفلوس and العمولة
  الباقية and اتحصّل drop and rise by that amount.

## Driving it with verify.mjs

- **Money.** `reports-money`: open الفلوس from the menu after a reload; each sum shows what a GraphQL
  aggregate over the same filter returns; the page is RTL with no console errors.
- **Money moves.** `reports-money-moves`: a probe deal and a payment of it, a deal-money run, a reload: the
  widget moved by the payment.
- **Money moves.** also: a fell-through deal with a 50k deposit leaves العربون where it was.
- **Funnel.** `reports-funnel`: open القمع; كل المكالمات and معاينات اتعملت show the API's counts, every chart is
  there, and the per-area bars are labelled by the area's name (cut short by Twenty to a few letters), never its id.
- **Funnel rates.** `reports-funnel-rates` records stage changes through the client tab, loses and reopens
  the buyer, adds a declined call, then checks the dated source links, stage counts and call rate after reload.
- **Monthly target.** `reports-monthly-target`: sets MONTHLY_TARGET to 1,000,000, opens الفلوس; the headline is
  this month's commission payments from the API over the same Cairo month and the deals row its live deals; the
  first row of شهر بشهر reads the same deals, their expected commission (after a deal-money run) and collected.
- **Today's quota.** `reports-today-quota`: with MONTHLY_TARGET at 1,000,000 and a probe call booked now, اليوم's
  حصة النهارده headline is ناقص (1,000,000 minus this Cairo month's commission payments) ج على هدف الشهر, and
  مواعيد تتحجز النهارده counts the API's booked calls of this Cairo day.
- **Per post.** `reports-post-report`: a probe post with two leads on it (one from an ad, replied to, a viewing
  done and a live deal; one untouched, its post picked on the جه من بوست card of its العميل tab) reads 2 1 1 1
  tagged إعلان on القمع.
- **Inventory.** `reports-inventory-gap` compares demand first and inventory first for two qualified buyers
  with three requests, a reposted flat above both budgets and an unconfirmed flat. Filter by area and sale,
  follow the single sourcing recommendation to Today, then change a reserved flat to Available and reload.
  Both buyers have a match and the area drops out of Today’s sourcing recommendation.
- `cleanup-reports` trashes the probes and puts MONTHLY_TARGET back.

### Weekly marketing plan

On Money, open the monthly target. Deduct only expected commitments that are still outstanding this month. Enter the eligible audience conversion, incremental viewers per release and releases per shoot. Compare the unrounded math and the Cairo calendar before accepting. An accepted estimate never schedules or publishes content.

`reports-release-plan` sets the target to the collected commission plus EGP 60,000. It checks the seven releases and three shoots, revises the audience estimate, exhausts capacity and covers the gap with other sources. Previewing must leave the saved plan unchanged. Include `cleanup-reports` to restore the original target.

## Buyer history sample

On a fresh dev stack, open Funnel (القمع). In `reports-funnel-sample`, هالة (عينة) has an answered call, a recorded move from Contacted (اتواصل) to Qualified (مؤهل) and a completed flat viewing. سلمى (عينة) has the booked land video viewing and the closed land sale. Her EGP 10,000 and the seller’s EGP 30,000 are commission. The EGP 100,000 deposit is separate.

An older workspace keeps its original buyer links and dates, including edits and records in the trash. To review the new sample, keep that workspace intact. In a fresh checkout, run `bash -c ". alameen/dev/lib.sh && create_env"` and set an unused `COMPOSE_PROJECT_NAME` starting with `alameen-` and four unused ports in `alameen/dev/.env`. This gives the sample its own database and storage. Run `alameen/dev/up.sh` twice there. The second run should leave the same two buyers and one recorded qualification.

## Next slice

The market note is built (slice 5, checked in features/posts.md as `post-market-note`). Left: who handled
this lead (#111's Now list), money by month as expected against collected side by side.

### Outstanding on this month’s deals

In Money, expand **Outstanding on this month’s deals** (باقي العمولة على صفقات الشهر). Compare months by the agreement date in Cairo. A closed deal has no separate closing timestamp. Each month's balance uses commission receipts linked to its agreements through today, even when the receipt falls in another month. The monthly cash headline uses payment dates instead.

Use two undated agreements, one paid after its due date, one due next month and one partially paid past its due date. Open the deal and receipt links. Check that a seller overpayment leaves the buyer's balance outstanding. Correct one missing date, reload and find it in buyer history. Only the corrected amount should move between categories. For an overdue balance, save a follow-up draft and reload. No message is sent. A late receipt is evidence of timing alone.
