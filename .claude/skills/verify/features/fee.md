# Fee agreed before the viewing (#69)

Funnel v2 step 6: the buyer's fee % is agreed on a call before anyone is shown a property. A Viewing holds
the fee % (العمولة المتفق عليها %), the date it was agreed (اتفقنا على العمولة يوم) and the call it was agreed
on (مكالمة الاتفاق على العمولة, a card on the viewing's page). Saving a viewing without a fee is never
blocked; a booked or confirmed viewing with no fee % is flagged instead. Steps live in `fee.mjs`.

## Sub-features

- `flag` القرارات on اليوم lists every booked or confirmed viewing with an empty fee % as من غير عمولة
  (no approve: filling the fee settles it; skip and snooze work as for every type). Edit opens the viewing.
- `view` معاينات من غير عمولة on المعاينات: the same viewings, the soonest first. المعاينات shows the fee %
  as a column, so a blank one stands out.
- `call` the viewing's مكالمة العمولة card picks the call; the call keeps the list of viewings agreed on it.

## How to get to it (user POV)

- Click المعاينات, New, give it a date: اليوم shows it as من غير عمولة, and معاينات من غير عمولة lists it.
- Open the viewing, fill العمولة المتفق عليها % and pick the call on مكالمة العمولة: after a reload of اليوم
  the decision is gone and the view no longer lists it.

## Driving it with verify.mjs

`node .claude/skills/verify/verify.mjs --only sign-in,fee-missing-flagged,fee-agreed-clears-flag,cleanup-fee`
