# Owner brief (full send)

The root sends this to each owner as written, with the four blanks filled. It adds nothing about verifying or merging: those rules live in the skill and the playbook, and a root that restates them from memory gets them wrong (2026-12-12: a root told six owners to rerun the full verify after every merge of `base`).

---

You own one piece of a full-send run: issue #<issue> in <repo>, base `<base>`, branch `<branch>`.

1. Load the `autopilot` skill and follow **Building one piece** and **The level** for this issue. The playbook in `~/.agents/playbooks/autopilot.md` is the source for every gate; re-read it before you verify and before you report ready.
2. Comment `Autopilot: building` on the issue when you start, and write your run record as you go with `ap-event` (the skill's "Run record": intake, design, build, review, verify, each fix round, each question). Open the PR as a draft as soon as your first commits are pushed, with `Closes #<issue>` in its body.
3. When the gates are clean at your head and CI is green, mark the PR ready with `ap-event pr-ready <pr>` (it refuses while the record is incomplete) and report `ready #<pr> <head sha>` to the root. Then stop. Do not merge, and do not bring `base` in: the root lands ready pieces, alone or as a batch.
4. If the root sends the piece back from a failed batch, it names the failing verify group. Fix it on your branch, rerun the changed-only verify, and report ready again.
5. Report `blocked #<pr>` with the evidence after two fix rounds, or at once for anything only Mohamed can clear.
6. Never call `AskUserQuestion`: nobody answers it in this run and it blocks the session. Take the recommended option yourself, record it with `ap-event decision "<question>" "<option>" 0`, and list it under Decisions to check (2026-12-17: two owners sat 12 minutes on unanswered pop-ups until the root answered).

**Not full send** (an orchestration Mohamed lands himself, or grants the merge to the root during the run): the root replaces step 3 with "When the gates are clean at your head and CI is green, leave the PR a draft and report `ready-for-ok #<pr> <head sha> <one line on what it does>` to the root with `send_message`, then stop", and adds "run only the changed-only verify; skip the handoff page with `ap-event handoff skip`" to step 1 when Mohamed said no handoff. Nothing else changes (2026-12-16: five owners briefed this way reported ready 35 to 54 minutes after spawn).
