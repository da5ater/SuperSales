# Group replies in shadow mode (ردود الجروبات)

B15 slice 6 (#77, reshaped by #100): the reply agent decides, once per request post, what it would send to the poster, and sends nothing. Real sending waits for the Vivia profile connection (#148) and the outreach queue (#53). Steps live in `group-replies.mjs`; the checkpoint pause is a step of `group-watcher.mjs`.

## Sub-features

- `decide` the `group-reply` job (every five minutes) reads open request posts with a drafted reply and no decision, oldest first. A group's نرد إزاي picks the action: رسايل بس (the default) is a message (`WOULD_DM`), رد علني a comment (`WOULD_COMMENT`), متردش nothing (`SKIPPED`). The text it would send (`agentReply`) is the drafted reply with its WhatsApp G-code link, and `agentAt` is when it decided. Each post is decided once.
- `guardrails` only between 9:00 and 21:00 Cairo time, at most 20 would-sends a Cairo day, one per run with a gap of 5 to 20 minutes after the last one, and a post older than 24 hours is skipped. A held post stays undecided for a later run.
- `mark` each would-send waits on اليوم as رد الوكيل, its detail the template's score (صح n من m). صح marks it right; غلط is set on the post (تقييم الوكيل). A template has earned auto at 95% right over at least 30 marked; the detail says when it has.
- `kill switch` ردود الجروبات on صحة الأقسام: off refuses the next group-reply run (`{ paused: 'groups.replies' }`).
- `checkpoint` when the desktop watcher meets Facebook's checkpoint, login or two-step page it calls `POST /s/group-replies-pause`, which turns ردود الجروبات off with فيسبوك as who changed it.

## How to get to it (user POV)

- اليوم: رد الوكيل items in القرارات, the switch on صحة الأقسام. A group's نرد إزاي on its record page.

## Driving it with verify.mjs

- **Shadow.** `group-replies-shadow`: six test-set requests in a new DM-only group and one in a متردش group go in through `/s/group-posts`, group-sort drafts them, and group-reply runs on a clock inside working hours, 25 minutes apart, until each is decided: six `WOULD_DM` with the draft (G-code included); the متردش group's request has no nudge from group-sort, so the agent leaves it alone. Another run changes none of them.
- **Mark.** `group-replies-mark`: every would-send is a رد الوكيل item with a score; approving one marks it `RIGHT` and it leaves the queue.
- **Kill switch.** `group-replies-kill-switch`: with the switch off a new request stays undecided and the run answers paused; back on, the next run decides it.
- **Checkpoint.** `group-watcher-checkpoint` (group-watcher group): after the watcher exits 3, the switch reads off, changed by فيسبوك, and group-reply is refused.
- **Cleanup.** `cleanup-group-replies`: destroys the posts, wishes, matches, groups and queue marks the steps made and turns the switch back on.
