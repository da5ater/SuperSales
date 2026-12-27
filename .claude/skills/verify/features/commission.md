# Commission collection

On Money, open a fictional EGP 3,000,000 sale with 1% due from each side.
Record EGP 10,000 from the buyer. Simulate a lost save response and use Retry.
Check that only one receipt exists. Record EGP 30,000 from the seller. Add a
100,000 deposit. Reload and check that expected, collected and outstanding
remain 60,000, 40,000 and 20,000.

Change the buyer rate to 2%, then agree on 25,000. Correct the receipt to
8,000 and replay that correction. Reverse the receipt, reopen the deal and
check the original payment ID, side, date, history, monthly total and balance.
The restricted agent cannot reverse the payment.

Add a disputed EGP 700 payment whose history says 800 was corrected to 600.
Recalculate and reload. Only the seller’s 30,000 adds to gross receipts.
Check the warnings on Money and Today, then confirm the payment and its history
remain intact. Filter for receipts needing review and switch to the list
with the deal open. Returning to the list keeps the filters. Cleanup removes
the probe payments, deal and person.
