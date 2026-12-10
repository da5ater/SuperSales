# Deals and viewings (B8 slice 1)

Viewing (معاينة), Deal (صفقة) and DealPayment (دفعة) in the alameen app. A Deal shows, per side, the
commission we expect, what was collected and what is still owed, all written by the `deal-money` job (every
5 minutes) from the deal's live payments. Steps live in `deals.mjs`.

## Sub-features

- `deal` the Deal page: الرئيسية in groups (الصفقة, جانب المشتري, جانب البايع, الشريك والوسيط, محسوب,
  السجل), cards for العقار, العرض, المشتري, البايع, الوسيط and المكتب الشريك, and a الدفعات tab whose
  Add New makes a payment of this deal.
- `money` each side's expected is its agreed amount, else its percent (1 by default) of the sold price; 0%
  with no agreed amount reads مش واخدين منه. Collected counts live payments whose purpose is that side's
  commission; a deposit (عربون) fills العربون only; a payment with no purpose counts nowhere (الدفعات الناقصة).
- `views` الصفقات (SUM of العمولة الباقية in the footer), الصفقات حسب المرحلة (kanban, SUM per column),
  عمولة لسه ما اتحصلتش (owes at least 1 EGP and did not fall through), الدفعات, الدفعات الناقصة,
  المعاينات and تقويم المعاينات.
- `median` a sale that did not fall through counts in its area's median price per m²; the صفقة لينا
  sighting of the same property is then dropped.

## How to get to it (user POV)

- Sign in, click الصفقات, New: the deal is saved empty (1% each side, مستني السعر). Fill اتباع بكام; within
  5 minutes the deal reads المتوقع من المشتري 1% of it, مدفعش.
- Open the deal, tab الدفعات, Add New, set دفعة إيه to عمولة من المشتري and the amount: after the next run
  the الرئيسية tab reads اتحصّل من المشتري and باقي على المشتري, and تحصيل المشتري دفع جزء.
- Click المعاينات, New, set النوع to فيديو.

## Driving it with verify.mjs

- **Create.** `deals-create`: New on الصفقات, then a run: the API has 1%/1% and UNPRICED. Sold price
  2,000,000 and the probe property (100 m²) set in the side panel, then a run: 20,000 expected per side,
  UNPAID, 40,000 owed, 20,000 per m².
- **Payment.** `deals-buyer-payment`: Add New on the الدفعات tab, purpose عمولة من المشتري, 5,000; the API
  has it on the deal. After a run the page (reloaded) reads 20k, 5k, 15k, دفع جزء and the seller مدفعش; the
  API agrees. A second run writes 0 deals.
- **Trash.** `deals-trash-payment`: the payment trashed through the API, a run: collected 0, مدفعش.
- **Seller only.** `deals-seller-only`: buyer 0%, seller 2.5% of 1,000,000: the buyer side reads مش واخدين
  منه, the seller expects 25k.
- **Viewing.** `deals-viewing-video`: New on المعاينات, النوع فيديو, the sample buyer; after a reload the
  page and the API have VIDEO, BOOKED and the buyer.
- **Median.** `deals-area-median`: the probe area with the deal (20,000/m²) and an OUR_DEAL post on the same
  property (30,000/m²): median 20,000. The deal set to اتفركشت: median 30,000.
- **Sum.** `deals-uncollected-sum`: عمولة لسه ما اتحصلتش after a reload lists the seller-only probe and not
  the fallen-through one, and its footer under العمولة الباقية reads the API's sum over the same filter.
- **Cleanup.** `cleanup-deals`: soft-deletes the probes and their events.

`--only sign-in,deals-create,deals-buyer-payment,deals-trash-payment,deals-seller-only,deals-viewing-video,deals-area-median,deals-uncollected-sum,cleanup-deals`.

## What running it settled (2026-12-10, stack alameen-b8, app 0.16.1)

- **SUM over a CURRENCY field.** The GraphQL aggregate works: `deals { sumCommissionUncollectedAmountMicros }`
  returned 58,000 EGP for the three sample deals (20,000 + 35,000 + 3,000, matching each deal's own field).
  The view footer shows it too: عمولة لسه ما اتحصلتش read Sum 20k, 63k and 83k under the three owed columns
  with the API at 83,000; `deals-uncollected-sum` checks the footer against the API. No NUMBER mirror needed.
- **fieldGroups.** They render on the 2.9 record page: the Deal's الرئيسية shows الصفقة, جانب المشتري,
  جانب البايع and the rest as collapsible sections (screenshot of `deals-buyer-payment`).
- **A relation card for a one-to-many to an object made in the same install** failed the whole install on
  Twenty 2.9 (`Migration action 'create' for 'pageLayoutWidget' failed`, 0.16.0); the payments are a table tab
  instead (0.16.1 installed). Inferred from the only difference between the two versions.
- **deal-money at 1,000 deals x 3 payments**, every deal a different sold price, so each write is its own
  request (the worst case): first run 1,000 deals written in 6.9 s (7.3 s wall) with 1,022 API calls (1,000
  updates, 6 deal pages, 16 payment pages); the next two runs wrote 0 in 0.77 and 0.78 s with 22 calls each.
  The 120 s timeout leaves room for about 15x that first run. Rerun with `node .claude/skills/verify/deals-load.mjs
  create`, `run` (as often as wanted), then `remove`, which destroys the probes.
