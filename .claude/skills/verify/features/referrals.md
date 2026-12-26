# Referral tracking (B6, #67)

Who sent a lead to us, and the reward we owe whoever brought a deal. On a Person, جه عن طريق links the person who
referred them; that person's رشّح لنا lists everyone they sent. On a Deal, جت عن طريق names who the reward is owed
to (picked by hand, usually the buyer's or the seller's جه عن طريق), مكافأة الترشيح is the amount, المكافأة is
لسه ما اتدفعتش or اتدفعت (empty means no reward), and المكافأة اتدفعت يوم the day it was paid. No job writes
these fields. Steps live in `referrals.mjs`.

## Sub-features

- `person` two cards on the العميل tab: جه عن طريق (pick one person) and رشّح لنا (everyone this person sent).
- `deal` a جت عن طريق card on the Deal page and a الترشيح section in its fields (reward, status, paid on).
- `deal` the view مكافآت ترشيح لسه ما اتدفعتش on الصفقات: deals whose reward is owed, the reward summed in the
  footer.

## How to get to it (user POV)

- Open a lead, tab العميل, card جه عن طريق, pick the person who sent them. Open that person: their رشّح لنا card
  lists the lead.
- Open a deal: pick جت عن طريق, type مكافأة الترشيح, set المكافأة to لسه ما اتدفعتش. Open الصفقات, view
  مكافآت ترشيح لسه ما اتدفعتش: the deal is there. Set المكافأة to اتدفعت: it leaves the view.

## Driving it with verify.mjs

- **Link.** `referrals-link`: two probe people (API); on the lead's العميل tab the referrer is picked on جه عن
  طريق: the API has the lead's referredById; after a reload the lead's card names the referrer and the
  referrer's رشّح لنا card lists the lead.
- **Reward.** `referrals-reward`: two probe deals (API) brought by the referrer, reward 7,000 owed each: the deal page
  shows the referrer card, 7k and لسه ما اتدفعتش; the owed view lists them with a Sum footer. One set to اتدفعت on
  the deal page: the API has PAID, the page reads اتدفعت after a reload, and the owed view lists only the other.
- **Agreement and settlement.** `referrals-settlement` opens Money with a new land sale. A buyer introduction
  alone adds nothing to unpaid rewards. Approve EGP 4,500 for another person, correct it to EGP 5,000 and check
  the subtotal. A salesperson cannot settle it. Record a simulated payment as an admin, replay the same request
  twice and reload. Check the single original date, the linked recipient and the remaining unpaid deals.
- **Cleanup.** `cleanup-referrals`: soft-deletes the probe deal and people and their events.

Sample data: هالة (عينة) جه عن طريق أحمد (عينة), and the closed land sale owes أحمد a 5,000 reward.
