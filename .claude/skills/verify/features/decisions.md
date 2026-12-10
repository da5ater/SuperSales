# Decisions (القرارات)

The command center's decisions queue (#85, slice 2): the اليوم page's one widget, القرارات. Every module says what it is waiting on a person for (`decisions` in its contract, `packages/twenty-apps/alameen/src/command-center/contract.ts`); the queue merges them, hides what a person skipped or snoozed, ranks the rest by money x urgency and shows the top 50 with the total. It replaces B10's three tables (مكالمات مستحقة, مطابقات جديدة, متابعات النهارده). Steps live in `decisions.mjs`; `today.mjs` holds the page helpers the leads and make-it-ours steps share.

## Sub-features

- `types` Vivia's one, `listing.notReady` (an AVAILABLE or UNCONFIRMED listing with viviaReady false; the detail lists viviaMissing in the checklist's own words (or لسه متراجعش before the readiness job has run), money the asking price, no due date, base urgency 1; no approve button, only edit, skip and snooze, because nothing short of filling the missing items makes it ready). The CRM's four: `call.due` (open OWNER_CALL task due by the end of today, approve المالك أكد), `call.escalation` (OWNER_ESCALATION, same approve), `match.new` (Match NEW, approve اتعرضت عليه), `followUp.due` (Person followUpAt by the end of today, not LOST as buyer or seller, approve اتابعت). "Today" is the worker's local day.
- `rank` score = money weight x urgency. Money weight is 1 for an unknown or non-EGP amount, else 1 + log10(1 + amount / 100,000). Urgency is the type's base (call 2, escalation 3, match 1.5, follow-up 2) x (1 + min(days overdue, 14) / 7). Ties: earlier due date (none last), then the key.
- `approve` a guarded write: the call closes its task (DONE) and confirms its listing again (lastConfirmedAt now, UNCONFIRMED back to AVAILABLE, the way listing-freshness reads a confirmation); the match becomes OFFERED; the follow-up date is cleared. The call writes the listing first, in one guarded write (UNCONFIRMED: status AVAILABLE and lastConfirmedAt now; AVAILABLE or RESERVED: only lastConfirmedAt; WITHDRAWN: untouched), then closes the task, so a failed listing write leaves the task open and the click repeatable. An item someone already settled answers `{ ok: false, reason }`, not an error.
- `skip` a `decisionMark` row (SKIPPED, the item's version). The item stays out while it keeps that version (the task's dueAt, the person's followUpAt, the match's updatedAt, a Vivia listing's missing items, or `unchecked` before the readiness job has run); a change brings it back. A null version on the mark reads as ''. A mark the person deleted (كل القرارات المؤجلة) is restored by the next skip or snooze.
- `stale` every answer carries the `version` the row showed; an item that changed since answers `{ ok: false, reason: 'القرار اتغير، اتحدث' }`, nothing is written, and the front reloads the list.
- `snooze` a `decisionMark` row (SNOOZED, until). Out until then; the choices are ساعة, بكرة الصبح (09:00 local), الأسبوع الجاي (09:00, 7 days on). A time not in the future is refused.
- `edit` تعديل opens the record: the listing of a call (the task when it has none), the match, the person.
- `routes` `POST /s/decisions` answers `{ items, total }`; `POST /s/decisions/act` takes `{ key, action: approve | skip | snooze, version, until? }`; a missing key or version or an unknown action answers `ok: false`. `/s/decisions` also takes an optional `limit` (verify passes 100000 to read the whole queue). Both need a signed-in caller.
- `display` lateness counts local calendar days: due yesterday at 18:00 seen at 09:00 reads متأخر يوم.

## How to get to it (user POV)

- Sign in, open اليوم. One list: type chip, the line (names in `<bdi>`), a second line, the money (1,200,000 ج), how late (متأخر ٣ أيام, النهارده) and four buttons. The row leaves at once after any of them; with nothing open it reads "مفيش قرارات دلوقتي".

## Driving it with verify.mjs

Each step makes its own probes (a stale listing 4,000,000 with a call due 2 days ago, a match on a 1,000,000 listing made 3 days ago, a seller asking 2,000,000 with a follow-up 5 days ago) and the formula puts them in the order follow-up, call, match (then Vivia's not-ready listing): neither the order of the money nor of the types.

- **Ranking.** `decisions-ranking`: the queue route lists the probes (a not-ready listing joins them, the vivia module) in follow-up, call, match, not-ready order with scores within 2% of the formula, one of each type from crm and vivia; the page shows the rows top to bottom in that order, each with its chip and approve label.
- **Approve.** `decisions-approve`: each approve button; after it GraphQL reads the task DONE, the listing AVAILABLE and confirmed just now, the match OFFERED, the follow-up date empty; after a reload no row and no route item; a second approve, an unknown key, an unknown action, a missing key and a missing version answer ok:false.
- **Skip.** `decisions-skip`: تخطي on the follow-up leaves a SKIPPED mark; gone after a reload (page and route); a second skip keeps one mark; deleting the mark shows the row again and skipping once more (over the trashed row) hides it, with one live SKIPPED mark; moving the person's followUpAt brings the row back.
- **Snooze.** `decisions-snooze`: أجّل offers the three choices; ساعة leaves a SNOOZED mark about an hour ahead; gone after a reload; a snooze to the past is refused; the mark's until moved into the past shows the row again.
- **Stale.** `decisions-stale`: the follow-up changes between the page load and the click; اتابعت writes nothing, the row returns with a new version, the old version is refused for approve, skip and snooze with no mark written, the fresh version is taken.
- **Edit.** `decisions-edit`: تعديل opens /object/listing, /object/match and /object/person of the probe records.
- **Cleanup.** `cleanup-decisions`: soft-deletes the probes and their marks and events; no probe key in the whole route answer (not only the top 50) or on the page after a reload. A failed run also removes the base `create-person` probe (`verify.mjs` cleanup).

`--only sign-in,decisions-ranking,decisions-approve,decisions-skip,decisions-snooze,decisions-stale,decisions-edit,cleanup-decisions`. The call and follow-up decisions also show in `queue-calls-due` (make-it-ours) and `queue-follow-ups`, `wish-auto-match` (leads).
