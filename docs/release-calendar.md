# Scheduling a Downtown Reel

Keep the calendar, exact approval and manual work in SuperSales. Use the
[Postiz API](https://docs.postiz.com/public-api/posts/create) for a future
connected publisher. The native calendar lets operators change a schedule
outside the approval flow. The trial found no reason to maintain a fork.

This release plans work without contacting a provider. Leave
`RELEASE_TEST_SINK` empty. For approval, configure the workspace's
`MEDIA_APPROVAL_KEY` with 32 random bytes as 64 hexadecimal characters.
Open the campaign, approve the cut in Footage and cuts, then open the release
calendar. For a photo, include an edited image in the approved cut. Choose
the exact account, copy and Cairo time. Review each entry in Today. A
manual task still needs a person to publish it. A disconnected account has
no remote reservation. A board move does neither.

On each review SuperSales checks the listing, export bytes, source files,
cut revision and destination. A listing update conservatively invalidates
approval, including an edit that later restores the original price. Reload
the calendar or refresh Today after changes by the other operator. If the
listing is withdrawn, existing approvals stop working. The board and Today
show outstanding cancellation requests until a matching confirmation
arrives. The local double simulates this exchange. A connected publisher
must independently check the current state before dispatch.

## Experiment for #259

We ran the prebuilt Postiz service from
`ghcr.io/gitroomhq/postiz-app:v2.31.0` on Linux amd64, digest
`sha256:acdd19e75a4fcd1d07156d62b7d8e051c15b05288f8ca7a5bab8f16b421ddce1`.
It ran separately on an internal network without a default route. Postgres
16, Redis 7, Temporal dev server and the Postiz backend, worker and web UI
ran locally. The organization, two Page accounts, MP4, Graph responses and
analytics were synthetic. No real Page received a request.

We entered the Arabic Downtown copy and clip once via the public API.
Both paths used the same scheduled item. Counts below describe
one attempt per path and cannot estimate a general error rate.

| Operation | API client | Signed-in calendar |
| --- | --- | --- |
| Move on Downtown Page 1 | One date update from 11:00 to 13:00 UTC on Dec 29, 2026 | One drag from Dec 29 at 15:00 Cairo to Dec 30 at the same time |
| Copy reentries / wrong accounts | 0 / 0 | 0 / 0 |
| Application switches from the API client | 0 | 1 to open Postiz |
| Read back | Same ID, Page and new time | Same ID and Page at 13:00 UTC on Dec 30 |
| Recovery | Delete removed the item and terminated its workflow | The API confirmed the drag on the same record |

A separate control reached the Graph sink once at its due time. Postiz
reported publication. Its Facebook adapter used the videos endpoint.
Actual classification as a Reel remains untested. The
[public analytics API](https://docs.postiz.com/public-api/analytics/post)
returned an empty array before delivery. Both analytics endpoints read
18 fixture views afterwards. We did not inspect the rendered analytics
panel.

**A blind retry created two scheduled items.** Repeating an identical
create request returned two different IDs. Both were cancelled before
delivery and both Temporal workflows terminated. Keep a durable delivery
key per approved destination and reconcile an unknown result before
retrying. Schedule each destination separately because this version uses
one date per create request and deletes a group together. Keep receipt
recovery in #268.

## Operating boundary

The selected layers took 2.6 GiB. One snapshot of five service processes
and a shell summed to 1,566,568 KiB RSS, including shared pages and excluding
Postgres, Redis, Chromium and Docker. This is a development observation.
The [production deployment](https://docs.postiz.com/self-host/installation/docker-compose)
also needs Temporal persistence, backups, TLS, monitoring and upgrades.
No hosting charge was measured. Review AGPL-3.0 obligations before modifying
or hosting a modified service.

Keep organization API keys server-side. A real Page requires a Meta app,
OAuth, Page permissions and applicable app review. Check requested scopes
for listing Pages, managing posts and engagement, reading engagement and
insights, and business management. Grant only what the deployment needs.
Keep Instagram disconnected without an authorized integration. Keep
[TikTok manual](https://developers.tiktok.com/doc/content-sharing-guidelines/)
unless an eligible integration passes review. Never expose the source
library to meet a provider's HTTPS media requirement.

## Recover a delivery

Open the campaign or Today. Refresh after the other operator acts. Each
row has its own approval. A disconnected account can use the manual path.
Open the approved file to save it, copy the text, and check the destination.
Only confirm after posting. Include an HTTPS post link when available.
Neither a reminder nor opening the file records a delivery.

For a disposable rehearsal, set `RELEASE_TEST_SINK` to `recovery` before
approving Facebook Page `test-page-268` and Instagram `test-instagram-268`.
Add a group or WhatsApp Status on the same campaign. Advance each test
destination to its due time with its simulation button. Reopen the campaign.
Check the Facebook receipt, then simulate reconnecting and retry Instagram.
The group or Status stays open. Clear the setting after the rehearsal.

The local Postiz double records acceptance and a lost acknowledgement in
one guarded campaign update. A lookup needs one matching signed acceptance.
An unknown result cannot be edited, cancelled or retried. Only the simulated
connection rejection allows retry. No network request leaves this double.
A real integration would need durable control of dispatch across systems.

For attribution, read the authenticated `/marketing-releases` list response.
Use only `CONFIRMED` entries and their `receipt`. Deduplicate by campaign
and `receipt.version`, the exact approved destination. Keep the receipt ID,
publisher, channel, account, time, link and frozen listing, cut, media
revision, export and digest. Never count `postiz-test` as real publication.
A manual receipt records a person's confirmation.

## Follow a simulated Page enquiry

Use a disposable workspace with the recovery sink above. On the Downtown
flat, enable limited Vivia replies or finish the checklist. Include this
line in the approved Page copy only if it matches the current asking price.

> السعر المعلن: 1800000 جنيه

After recovering the test receipt, open **Post enquiries** in the campaign
calendar. Simulate the price comment twice. Open the linked Twenty buyer
and listing in their own tabs. Return to the conversation and ask about
installments. An unapproved answer stays private on the listing. Transfer
to sales. Either authorized operator can take ownership. The owner can
book a test viewing and record attendance or
a no-show. Choose **Back to post** to see the held count. Refresh to pick
up another operator’s changes.

The signed-in simulator accepts a Chatwoot-style `message_created` event
on `/marketing-enquiries`. It never registers a webhook or sends a reply.
Use the exact campaign ID, receipt version, Page account and published
receipt ID. The Postiz reservation ID cannot identify the published post.
Manual confirmations remain separate. Unmatched events return
`unresolved` and create no buyer or viewing.

Each signed thread lives under `releasePlan.inbox` on the campaign. For
reports, use the authenticated list action with `campaignId` and `version`.
It checks the confirmed receipt and the current Twenty buyer and viewing.
Only a matching `DONE` visit earns credit. Treat the entire test path as
simulated activity. The rehearsal writes disposable records in Twenty.
