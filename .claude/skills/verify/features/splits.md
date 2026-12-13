# Splits (B8, #73 and #71)

The split agreed with another office before a listing goes to it, a realtor's usual share, and the money we pay
a partner office. Steps live in `splits.mjs`.

## Sub-features

- `share` المشاركات مع المكاتب (ListingShare): a listing, an office, the office's percent of our whole commission
  (empty until someone sets it, and an empty one fills nothing), the date it went out and a note. Shown on the listing's المشاركات tab and on the office's
  المكتب tab (عروض اتشاركت معاه). A share made with New is named "office ← listing" by the next deal-money run.
- `fill` a Deal with a partner office and no نصيب المكتب الشريك % takes the newest share's percent for its listing
  and that office; a Deal with no نصيب الوسيط % takes its realtor's نصيبه كوسيط % (Person, العميل tab). Written
  once, guarded on the deal's updatedAt: a later edit of the deal's percent stays, and an edit racing the run wins.
- `payout` a payment with purpose دفعنا للشريك counts in دفعنا للشريك and leaves باقي للشريك (share less paid,
  never below 0); it is never commission collected. View لسه علينا للشركاء lists deals still owing a partner,
  with sums in the footer.

## How to get to it (user POV)

- Open a listing, tab المشاركات, Add New: pick the office, set the percent. Within 5 minutes the row is named.
- Open a deal on that listing, set المكتب الشريك to that office and leave its percent empty: within 5 minutes
  the percent reads the agreed one and نصيب الشريك is worked out.
- On the deal's الدفعات tab add a payment, دفعة إيه = دفعنا للشريك: باقي للشريك drops by it.

## Driving it with verify.mjs

- **Share.** `splits-share-listing`: a share saved empty then linked (the New path) and an older one at 50%: one
  run names both "office ← listing", a second names none; the listing's المشاركات tab (reloaded) lists the newer
  one's note and 40%, and the office page lists the share.
- **Fill.** `splits-deal-fill`: a closed 1,000,000 sale at 1% a side on that listing and office, led by a realtor
  whose usual share is 30%: the run fills 40 (not the older 50) and 30; partner 8,000, realtor 3,600, on the page
  after a reload. The partner percent edited to 25 stays after the next run: partner 5,000, realtor 4,500. The
  realtor's العميل tab shows 30.
- **Payout.** `splits-partner-payout`: 3,000 paid out leaves 2,000 owed and no commission collected; the deal is in
  لسه علينا للشركاء; paying the other 2,000 takes it out.
- **Cleanup.** `cleanup-splits`.

`--only sign-in,splits-share-listing,splits-deal-fill,splits-partner-payout,cleanup-splits`.
