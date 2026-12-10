# B6 brief: people, wishes, stages, calls (2026-12-09)

Goal: B6 (#36) in the `alameen` Twenty app so Mohamed can track every lead: who they are (buyer/seller/broker), what they want (Wish, طلب), where they stand (stage), and every call. Built to a click-through handoff on the clean dev workspace عقارات الأمين.

Read: issue #36 and its comments, #38 (data model, both comments: the long model comment and the 2026-12-07 amendments), sub-issues #56–#68 (`gh issue view N --repo da5ater/alameen`; GH_TOKEN=$(gh auth token --user da5ater)), plans/B10.md and B5-jobs.md in ~/.claude/orchestrate/alameen/plans/ for how the app, jobs and make-it-ours are built, the app at /home/mohamed/Personal/alameen-b5/packages/twenty-apps/alameen (README first), the verify skill .claude/skills/verify/SKILL.md, and the trap list ~/.claude/skills/autopilot/projects/alameen.md.

Settled (do not reopen):
- Two stage lists. Buyer: started → qualified → call booked → call → fee agreed → viewing → deal. Seller: started → qualified → call → shoot booked → listed. Both can end lost. Stages live on the Person / Wish (Opportunity is off since B10).
- Source values: ad, post, group, page DM, direct outreach, referral, sign, Dad.
- Brokers: a broker Person links to their Office (Company, shown as المكاتب, with `relationship` عادي/شريك/محظور from B10). Blocked follows the Office; partner offices are exempt.
- Privacy of people seen in groups is roadmap (#49), not now: build broker detection as #36 says.
- Viewings and deals are B8 (#39); B6 doesn't build them. Fee and commission are B8.
- App idiom (#43): defineObject/defineField/defineIndex in the app, no core edits, no tenant_id. Performance (#41): index relation and filter fields, batch jobs, before/after numbers. Data rules (#42): derived fields rebuilt by jobs, idempotent, constraints over app checks. Twenty writes max 200 rows per call.
- Auto-match per #43 runs on a database-event trigger (logic function on Listing/Sighting created).

Mohamed's split rule: a plan over ~1,500 lines splits. Proposed cut (the panel may change it, with reasons):
- **B6a (this PR):** Person fields (role, buyer fields incl. #60 money, seller fields, source, temperature #62, consent #63, first-reply time #61, follow-up date and booked call #56, lost reason #58, referred-by #67), stage (two lists), Wish object with relations, Call object (#59 fields, objections #58), broker likelihood from phones/groups/posts seen, auto-match Wish ↔ new Listing/Sighting with a notification to Mohamed, Leads views by stage in Arabic, Today additions that these unlock (follow-ups and booked calls due, part of #74).
- **B6b (next PR):** #57 reminder chain and silent lost timer, #64 one person per phone (merge), #65 offered log, #66 buyers waiting on a listing, #68 nurture list.

Questions the panel answers with evidence (file:line in Twenty source or the app):
1. Data shape: each object/field/enum, which side of the record/derived line, relations and their indexes. One stage field or two (buyerStage, sellerStage)? A Person who is both buyer and seller?
2. Where does stage live: Person, Wish, or both? (A buyer can have two wishes.)
3. Broker detection: what is "seen" stored on (Sighting poster phones already exist from B5?), how likelihood is derived and by what job/trigger, how blocked is read.
4. Auto-match: the exact Twenty mechanism for a database-event logic function in an app (prove it exists in v2.9 source), the match rule (types, area, budget band vs price normalized, cash/installments vs listing installments, deal type), how "notifies" is delivered (task on Today? notification?), idempotency (no duplicate notification on update/retry).
5. Leads view by stage: how a kanban/grouped view by a select works in the app SDK.
6. What to verify headless (verify steps), and the size estimate per unit; whether B6a fits ~1,500 lines.

Output: a plan file with data shape first, units in order each ending in a check (unit 1 a blocking spike on the riskiest mechanism), invariants for the reviewer, verify steps, size, and open product questions for Mohamed (only real product calls, max 4, each with a recommended answer).
