# Referral tracking (B6, #67)

The buyer’s **Referred by** relation identifies the introducer. The deal’s **جت عن طريق** relation
identifies the reward recipient. They can be different people.

## How to get to it

1. Open the introducer’s Client tab (العميل) and find the buyer in رشّح لنا. Follow the buyer to the sale.
2. On Money, open Referral rewards (مكافآت الترشيح). Review the sale, choose the recipient and enter
   the agreed terms and amount. Confirming the agreement adds that amount to the unpaid subtotal.
   A referral alone does not count. Review older records without confirmed terms before paying them.
3. Use Record simulated payment and confirm. Reload Money and check the paid date and the unpaid
   subtotal. The sale also leaves the unpaid referral view in Deals. No funds move.
4. To change the display language, open Settings → Experience → Language.

## Driving it with verify.mjs

- **Link.** `referrals-link`: two probe people (API); on the lead's العميل tab the referrer is picked on جه عن
  طريق: the API has the lead's referredById; after a reload the lead's card names the referrer and the
  referrer's رشّح لنا card lists the lead.
- **Reward.** `referrals-reward`: two probe deals (API) brought by the referrer, reward 7,000 owed each: the deal page
  shows the referrer card, 7k and لسه ما اتدفعتش; the owed view lists them with a Sum footer. After a simulated payment on Money, the API has PAID, the page reads اتدفعت after a reload, and the owed view lists only the other.
- **Agreement and settlement.** `referrals-settlement` opens Money with a new land sale. A buyer introduction
  alone adds nothing to unpaid rewards. Approve EGP 4,500 for another person, correct it to EGP 5,000 and check
  the subtotal. Filter to this sale and check EGP 5,000 owed on both board and list.
  A salesperson cannot settle it. Record a simulated payment as an admin, replay the same request
  twice and reload. Check the single original date, the linked recipient and the remaining unpaid deals.
- **Cleanup.** `cleanup-referrals`: soft-deletes the probe deal and people and their events.

Sample data: أحمد (عينة) referred both هالة (عينة) and سلمى (عينة). The land sale to سلمى records EGP 5,000 for أحمد without confirmed terms.
