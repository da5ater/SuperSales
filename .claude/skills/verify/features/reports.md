# Reports: الفلوس and القمع (B11 slices 1 and 2)

Two standalone pages of the alameen app, built from Twenty's chart widgets; القمع also has one live widget (النسب) for the numbers a chart cannot divide.
Steps live in `reports.mjs`.

## Sub-features

- `money` الفلوس: eight sums over Deal (العمولة الباقية, المتوقع and اتحصّل per side, العربون, نصيب المكاتب
  الشريكة, نصيب الوسطاء), a bar of what is still owed per stage, a pie of deals per collection status and a
  line of commission payments per month. Fell-through deals are excluded from every Deal widget.
- `funnel` القمع: people per buyer stage and per seller stage (a bar each, in the select's order, empty
  stages left out), calls by outcome, all calls, viewings by status, viewings done, wishes per area and
  properties per area (bars biggest first, labelled by the area's name).
- `funnel-rates` النسب on القمع (a front component over `POST /s/funnel-rates`): the close rate (booked calls over
  booked plus not interested, "لسه قليل" under 30 decided calls) and, for buyers and sellers, the share of people
  who moved on from each step. Without stage history a person counts as having reached every step up to their
  current stage; lost people count only toward the first step.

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
- **Funnel rates.** `reports-funnel-rates`: open القمع; the النسب widget's close-rate line and the first buyer step
  row (advanced/reached and the whole percent) are what the API's counts give by the same rules.
- `cleanup-reports` trashes the probes.

## Next slice

Monthly
target against actual (needs a target setting), per-ad report, the market note, who handled this lead
(#111's Now list), money by month as expected against collected side by side.
