# Verify a shared shoot in التسويق

Run this check on a disposable development workspace with the sample flat and test logins.

```sh
node .claude/skills/verify/verify.mjs --only sign-in,marketing-shared-shoot
```

The `marketing-shared-shoot` step uses two Arabic browser sessions. It leaves the English verification session open.

1. Mohamed opens **التسويق** and selects **الأسبوع ده**. He assigns Dad a shoot for **بيع شقة وسط البلد (عينة)** due today in Cairo. The card shows its thumbnail, assignee, date, blocker, and next action. Both names appear in `bdi` elements. Technical details start hidden.
2. The verifier repeats the same create request. The server must return one campaign. Mohamed opens the flat's property by keyboard from a scrolled board. Back restores the week filter, scroll position, and focus.
3. The verifier checks the same record ID in the test workspace. The record must be absent. Both the agent and the outsider must fail to read the record, list or create campaigns, or move the card.
4. Dad opens **اليوم** and selects **التسويق**. He clears the blocker and presses Escape. The saved blocker must remain. He reopens the card, clears the blocker, and changes the due date within this week. He moves **خطة** to **مونتاج**. Mohamed reloads and sees the new date and stage. A stale update must fail.
5. Dad opens **التسويق** on the listing and opens the same shoot. Mohamed starts with a blank brief, saves a manual script and reopens it. He chooses a focus from his recording, compares three local suggestions and checks the price and the open installment question. He edits one opening, regenerates another, marks a shot and saves with suggestions off. Dad sees the same revision. A changed question and an older revision must each block a stale save. The check removes the temporary question and checks the original campaign count before Dad adds a second shoot two weeks later. Mohamed sees both campaigns on the board. Only the first appears this week.
6. Mohamed opens the first card for editing. The verifier changes the stage directly in Twenty without changing the revision. Mohamed's save must report a conflict and preserve the new stage. After reloading the latest version, Mohamed schedules the shoot and saves revision 3. The installed update filters by listing, revision, and the millisecond range of the original `updatedAt`.
7. The verifier creates a separate listing and campaign, then withdraws that listing. The board must hide both. Attempts to schedule the shoot or create another campaign must return `unavailable`. The listing must stay withdrawn and the campaign must remain unchanged. The verifier checks for new posts, sends, and decisions.

The verifier compares the flat's existing posts, media send count, and decision count before and after the changes. The sample already has a post. The step makes no provider calls. It simulates a retry and a stale edit by replaying requests against the installed route. The browser sessions, record reads, and workspace checks use the local stack.

On success or failure, the step closes both sessions, soft-deletes its campaigns, disposable listing, and events, and checks the campaign and listing IDs are gone. Screenshots include `marketing-plan`, `marketing-property`, `marketing-return`, `marketing-partner-edit`, and `marketing-two-shoots`.
