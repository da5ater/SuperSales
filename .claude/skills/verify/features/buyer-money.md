# Buyer money (#60)

Whether a buyer can pay now or must sell their own place first (and which seller lead that sale is), whether they will come to a viewing or want videos only, and the down payment and installment years they can manage; matching reads that money for an installments wish.

## How a user reaches it

- A person's العميل tab, بيانات العميل: الفلوس (جاهزة / لازم يبيع الأول), المعاينة (ينزل يعاين دلوقتي / فيديوهات بس), مقدم يقدر عليه, سنين التقسيط.
- The same tab: البيعة اللي مستنيها, a card linking the buyer to the seller lead whose sale frees their money; on that seller's العميل tab, مشترين مستنيين بيعته lists the buyers waiting on it.
- Matching: a wish in تقسيط with أقصى مقدم or أقل سنين تقسيط left empty uses the buyer's مقدم يقدر عليه and سنين التقسيط instead; a value on the wish wins. An edit of the buyer's money is picked up by the five-minute match job (it re-reads the wishes of people changed in its window).

## What proves it (`buyer-money.mjs`)

| Step | End state checked |
| --- | --- |
| `buyer-money-fields` | On a probe buyer's العميل tab, الفلوس set to لازم يبيع الأول and المعاينة to فيديوهات بس by clicking are saved (MUST_SELL_FIRST, VIDEOS_ONLY on the server). On the unlinked buyer, Enter on اختار البائع opens the existing picker. Choosing عادل saves his id. With 150,000 down and 5 years set through the API, a fresh page load shows all five on the buyer's tab, and the seller's العميل tab lists the buyer under مشترين مستنيين بيعته. |
| `buyer-money-match` | An installments wish with no caps of its own, three 1M listings on the sample flat: at 150,000 down and 5 years match-recent matches only the 10%-over-5-years one; after the lead's down payment goes to 250,000 the next match-recent adds the 20%-over-5-years one; the 10%-over-3-years one never matches. |
| `cleanup-buyer-money` | Probe people, wish, listings, matches and their events are trashed. |

Run: `node .claude/skills/verify/verify.mjs --only sign-in,buyer-money-fields,buyer-money-match,cleanup-buyer-money`

No sample data: the probes make their own buyer, seller, wish and listings.
