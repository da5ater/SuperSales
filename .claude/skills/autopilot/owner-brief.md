# Owner brief (full send)

The root sends this to each owner as written, with the four blanks filled. It adds nothing about verifying or merging: those rules live in the skill and the playbook, and a root that restates them from memory gets them wrong (2026-12-12: a root told six owners to rerun the full verify after every merge of `base`).

---

You own one piece of a full-send run: issue #<issue> in <repo>, base `<base>`, branch `<branch>`.

1. Load the `autopilot` skill and follow **Building one piece** and **The level** for this issue. The playbook in `~/.agents/playbooks/autopilot.md` is the source for every gate; re-read it before you verify and before you report ready.
2. Comment `Autopilot: building` on the issue when you start, and write your run record as you go with `ap-event` (the skill's "Run record": intake, design, build, review, verify, each fix round, each question). Open the PR as a draft as soon as your first commits are pushed, with `Closes #<issue>` in its body.
3. When the gates are clean at your head and CI is green, mark the PR ready with `ap-event pr-ready <pr>` (it refuses while the record is incomplete) and report `ready #<pr> <head sha>` to the root. Then stop. Do not merge, and do not bring `base` in: the root lands ready pieces, alone or as a batch.
4. If the root sends the piece back from a failed batch, it names the failing verify group. Fix it on your branch, rerun the changed-only verify, and report ready again.
5. Report `blocked #<pr>` with the evidence after two fix rounds, or at once for anything only Mohamed can clear.
