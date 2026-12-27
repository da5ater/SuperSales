# Offered log (الترشيحات, #65)

Which listing was proposed to which buyer, when, and what they answered; a buyer is never offered the same listing twice.

## How a user reaches it

- الترشيحات in the menu: every Proposal, newest first (كل الترشيحات), and لسه مردوش, the ones with no answer yet, oldest first.
- A listing's الترشيحات tab: the buyers it was proposed to, with Add New.
- A person's العميل tab: طلب المشتري والعروض compares active requests with visible matches. The اترشح له table below still offers Add New.
- اتعرضت عليه on a مطابقة جديدة in القرارات on اليوم logs the Proposal itself.

## What proves it (`offered.mjs`)

| Step | End state checked |
| --- | --- |
| `offered-approve-logs` | A probe buyer's new match, approved with اتعرضت عليه on اليوم: the Match reads OFFERED and one WAITING Proposal for the buyer and listing exists, named for the listing and dated now; a match-recent rerun makes no second one; the match is gone from the server's whole queue. |
| `offered-never-twice` | The buyer's second wish fits the offered listing: neither match-recent nor match-nightly makes a Match for it. A control listing made in the same run fits both wishes and gets exactly one Match for the buyer. |
| `offered-by-hand` | A Proposal created empty (as New saves it) and then given buyer, listing and مهتم: the listing's NEW match turns OFFERED and leaves اليوم, and the Proposal is named "buyer ← listing". A listing proposed while RESERVED and then put on the market gets no Match for the buyer, while the sample buyer, never offered it, gets one. |
| `offered-from-match-page` | A match set to مهتم through the API (as on its page): the next run logs an INTERESTED Proposal. The listing's الترشيحات tab shows the buyer and مهتم, and the buyer's العميل tab shows اترشح له with all three probe listings, each after a fresh page load. The buyer context shows both wishes, the control as suggested only, the recorded waiting and interested outcomes, and a manual offer without a match. Cancel a first offer, record it, repeat the interested listing, check both outcomes after reload and return from the Today explanation. |
| `cleanup-offered` | Probe people, wishes, listings, matches, proposals and their events are trashed; the two original proposals stay linked to the correct buyers. |

Run: `node .claude/skills/verify/verify.mjs --only sign-in,offered-approve-logs,offered-never-twice,offered-by-hand,offered-from-match-page,cleanup-offered`

Sample data (`alameen/dev/seed.mjs`, id block 16): سلمى bought the land after showing interest (مهتم). هالة declined the house for rent (مش مهتم, with a note). Her apartment wish still gets a new flat match.
