# الاتصالات (Connections)

#148 slice 1: one card per outside account the system works through, with its live state, and a one-time Connect for the AI model. Steps live in `connections.mjs`. Meta and the AI provider are stand-in servers on local ports; the steps refuse to run over a real `FB_COMMENTS_USER_TOKEN`, `FB_PAGE_TOKEN` or `AI_API_KEY` and put every variable back at cleanup (secrets to empty).

## Sub-features

- `cards` the page الاتصالات, last in the menu: Meta (فيسبوك), بروفايل فيفيا, الذكاء الاصطناعي, each with a chip متوصل / بيخلص بعد N يوم / محتاج توصيل تاني / مش متوصل / لسه and a line of detail. `POST /s/connections` answers `{ now, canConnect, accounts }`, never a token or key.
- `meta` the Page token in `FB_PAGE_TOKEN` asks Meta's `/debug_token` about itself: never expires is متوصل, 14 days or less is بيخلص بعد N يوم, invalid, past its end or missing `pages_manage_posts` / `pages_read_engagement` is محتاج توصيل تاني with Meta's reason. When debug_token is refused, a read of the Page with the token decides.
- `ai` وصّل opens address, key and model. `POST /s/connections/ai` tries one one-token chat completion and saves `AI_BASE_URL`, `AI_API_KEY` (secret, encrypted) and `AI_MODEL` only when it answers; a refusal shows the provider's words and saves nothing. The key field leaves the page on save.
- `seat` Connect needs the APPLICATIONS permission (the Admin). A seat sees the states and 'التوصيل لصاحب الحساب بس'; its POST is refused before the provider is called.

## How to get to it (user POV)

- Sign in as the Admin, open الاتصالات from the menu. Press وصّل on الذكاء الاصطناعي, paste the address, key and model, press جرّب واحفظ: the chip turns متوصل.

## Driving it with verify.mjs

- `connections-cards`: every variable emptied; three cards; Meta and the AI مش متوصل, Vivia لسه; the Admin's وصّل.
- `connections-meta-expiring`: a stand-in page token that ends in 5 days; `/s/connections` answers Meta expiring with daysLeft 5 and no token in it; the card reads بيخلص بعد 5 يوم.
- `connections-page-feed` checks an Admin can preview, subscribe once and reload the selected Page while a salesperson cannot call the provider. The fake grants no reply access. Revoke comment reading, recheck with Enter, inspect the missing permission and recovery instructions, then restore access and confirm the subscription without another write.
- `connections-page-comments` runs after the local feed subscription. It checks the challenge token, tampered signature, self reply, original Arabic text, replay, edit and removal through the installed callback and reads the private row after each transition. It fails on any provider write.
- `connections-ai-connect`: a wrong key shows 'الخدمة رفضت المفتاح: Incorrect API key provided' and saves nothing; the right key turns the card متوصل, the key field is gone, the variables hold the address and model, and a later `/s/connections` reads connected with the saved key.
- `connections-seat`: the salesperson (`agent`) gets canConnect false with three accounts; their connect answers 'التوصيل لصاحب الحساب بس' with no call to the provider. Needs the seeded seats (`ALAMEEN_TEST_LOGINS=1`, set by up.sh).
- `cleanup-connections`: all connection variables back (secrets empty), the stand-in closed.

`--only sign-in,connections-cards,connections-meta-expiring,connections-page-feed,connections-page-comments,connections-recovery,connections-facebook,connections-reply-once,connections-ai-connect,connections-seat,cleanup-connections`.

## #235 · Page feed only

See [Facebook Page comments](../../../../packages/twenty-apps/alameen/README.md#facebook-page-comments) for deployment and recovery. `connections-facebook` inspects the configured official link without opening it, then uses the loopback dialog for managed Page choice, denial, interruption, cancellation, wrong Page, duplicate completion, restricted access, workspace isolation, expiry and reconnect. Run it with sign-in and cleanup-connections.

The Graph v26.0 stand-in exercises `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content` and Page management access. The Page token is fetched for this Page only. The card reports missing `pages_manage_engagement` or moderation separately. No public reply endpoint is called. A readback of the app's `feed` subscription cannot prove callback setup, app review or access to a non-role user's comment. Verify those with an authorized real Page pilot after the receiving webhook lands. Real grants, endpoint and task behavior remain unverified.

## #263 · Receive only

The callback URL ends in `/s/page-comments`. In the application settings, `FB_COMMENTS_VERIFY_TOKEN` must match the verification token chosen for the callback. Set `FB_COMMENTS_APP_SECRET` to the secret for `FB_COMMENTS_APP_ID`. Both secrets are separate from WhatsApp and the publishing token. The local test uses synthetic values and clears both during cleanup.

A new comment requires a signed Page feed notification and a confirmed subscription. A signed edit or removal on the selected Page clears the stored text even when the grant check is offline. A replay cannot reopen the record. Listing matching, checking the latest text on Facebook, showing the result in اليوم and replying are outside this step. Local fixtures do not prove delivery or permissions on a real Page.

With a subscribed Page and the trial disabled, open a matched question in اليوم and choose راجع الرد المقترح. Check the parent comment, the price against the published post and the no-send notice. هرد بنفسي records a manual takeover. Reload and review the same question to confirm it stayed manual. The configured check uses the loopback Graph stand-in, revokes access, changes the asking price and confirms neither a stale takeover nor a delivery succeeds.

## Trial sign-in and Page reply review

Use the verifier's disposable workspace. The trial requires TEST_CONNECTION_ORIGIN and FB_GRAPH_URL to match the same numeric HTTP loopback origin. The native window fixture uses ALAMEEN_TRIAL_ORIGIN for that origin. Leave the trial disabled elsewhere. The local authority issues short-lived, single-use consent challenges. Only the administrator can exchange them. The Vivia session and Page user grant are secret application variables. No password is collected.

Run the existing Page steps first. Then run `connections-recovery`, `connections-facebook` and `connections-reply-once` before `connections-ai-connect` in the same process. Cleanup clears disposable secrets and restores the previous non-secret variables.

In the local dialog, موافق grants read access. The operator can prepare a draft. Choosing موافق مع الرد المحلي also permits a test reply after review. Official sign-in requests only the read and subscription permissions.

On اليوم, open راجع الرد التجريبي. Check the question, author, time, post, listing and parent. Select اعتمد المسودة and press Escape or إلغاء الاعتماد to withdraw approval. To deliver to the local stand-in, approve again and select جرّب الرد محليًا. The approved price format is a separate caption line such as «السعر المعلن: 1500000 جنيه» matching the current EGP asking price. A different or absent price stays private. The preview is tied to the displayed mapping, parent and current listing. The test button cannot send outside the local stand-in. Pending or uncertain receipts stay locked until a matching reply is visible. Expiry, revoked access and stopping Vivia prevent a new delivery.

The 06:17 worker-local job checks trial sessions. Today rechecks them for current recovery actions. No paid AI check is scheduled. A trial receipt does not establish a live Page grant or a real public reply.
