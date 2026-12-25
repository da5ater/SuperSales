# Buyer priority

Run against the seeded dev workspace from the repository root.

    node .claude/skills/verify/verify.mjs --only sign-in,buyer-priority,cleanup-buyer-priority

- `buyer-priority` opens العميل for a disposable WARM buyer with one unanswered call. Mark HOT with a reason and save the ranking. The buyer stays WARM. Correct the call to interested and reopen the record. The live evidence list now includes the buyer. The saved comparison still lists the buyer only under manual HOT, links to the original unanswered call with its Cairo date and shows attendance as unknown.
- `cleanup-buyer-priority` removes the call, buyer and events, then checks that none remain live. The snapshot can belong to another buyer, so cleanup identifies it by the probe buyer and reason in its saved choices and removes it by event ID.
