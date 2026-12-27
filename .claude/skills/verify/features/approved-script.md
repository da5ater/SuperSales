# Approved call scripts

Run `node .claude/skills/verify/verify.mjs --only sign-in,approved-script,cleanup-approved-script` on the isolated development stack. The verifier creates four fictional buyers, two viewings, one deal with synthetic receipts and a unique source code. It uses the English admin, an Arabic admin and a restricted agent. It never sends a message.

1. Open **Funnel → Private call scripts** (القمع ← نصوص المكالمات الخاصة). Enter the source code, choose **Type** and enter `script`. Select **Result**, fill it, then deselect it with Space. Press Enter on **Preview selected fields** (عاين الحقول المختارة). The omitted result must be absent. Use **Import selected fields** (احفظ الحقول المختارة) twice with the same preview. Check that the stored identity and revision stay the same. Add the extended fields and import again. Only the selected revision changes.
2. Set the dates around today, record the owner and decision rules, and enter “Would a video viewing help?” in **Spoken script only**. Use **Save edits → Approve version** (احفظ التعديلات ← اعتمد النسخة). Record the version.
3. Open the fictional buyer’s **Client** tab and choose **Start call** (ابدأ مكالمة). Choose the approved script. The warning explains why a blank answer counts as an assignment alone. Select **Spoke**, enter what was said, choose **Simulate WhatsApp without sending** (جرّب واتساب من غير إرسال), enter a different line, choose the deal and use **Log call** (سجّل المكالمة). Reload the deal and check its **Variables** tab for the version and call.
4. [Compare viewing offers](#compare-viewing-offers) using the same approval. Reopen the source. Import a conflicting keep rule and check that the manual value survives. Edit the script and choose **Pause suggestions** (وقّف الاقتراحات). A new call must omit the paused script. Reload **Funnel**, select the buyer and check the original version, words, separate exposure links and linked deal.
5. Check that private fields and suggestions stay hidden from the agent and the other workspace has neither record. Open the paused version in Arabic at a 390-pixel width. Cleanup removes the synthetic rows and their events and checks for surviving records.

## Compare viewing offers

Use only disposable records. Keep the approved version, source channel and Cairo date range fixed. Log all four calls with **Spoke**. Record the same words for the first three. For the last one, leave the words blank and enter a simulated WhatsApp draft.

Open **Funnel → Private call scripts → [source code] → Compare viewing offers** (القمع ← نصوص المكالمات الخاصة ← رمز المصدر ← قارن عروض المعاينة). Check the source and dates against the approval. Start an entry, clear the travel cost and press Escape. It must leave no record. Select each call, confirm **Fictional eligible buyer** (مشتري خيالي مؤهل للتجربة) and choose **Free** (مجانًا) or **EGP 1,000** (١٬٠٠٠ جنيه). Mark **Qualified conversation** and **Offered viewing** on the first three only. Fill both costs and choose **Save simulation** (احفظ المحاكاة).

| Buyer | Offer and evidence | Travel and time cost in EGP |
|---|---|---|
| سلمى | Paid, linked attended viewing, **Simulated EGP 1,000 collected**, closed sale | 60 and 40 |
| ليلى | Free, linked no-show | 80 and 25 |
| مروان | Paid, **Declined before booking** (رفض قبل الحجز) | 0 and 0 |
| أميرة | Free assignment only, no offer control | 0 and 0 |

Reload and reopen the comparison. Both groups have two eligible buyers. Only one free buyer heard the script. Both paid buyers heard it, and the decline stays in the denominator. The paid group shows EGP 3,200 in gross commission from the fictional receipt. The EGP 400 deposit and EGP 1,000 simulated fee contribute nothing to that total. The real fee fields and commission totals must stay unchanged across the simulation in both workspaces.

Change the no-show back to booked. Choose **Refresh evidence** (حدّث الدليل) and check for one pending result. Restore the no-show and refresh again. The comparison stays **Inconclusive** (النتيجة غير حاسمة) because the groups are tiny and selected manually. Check the same report in Arabic after pausing the version. The restricted agent cannot read the study. Run `cleanup-approved-script` to remove the probes and verify no live rows remain.
