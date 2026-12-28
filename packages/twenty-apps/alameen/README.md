# alameen

The Al-Amin Twenty app: the Desouk real-estate objects (Property, Sighting, Listing, Area) and the leads
(Wish, WishArea, Match, buyer and seller stages on Person) with Arabic source labels and English presentation metadata, built with `twenty-sdk`. A standalone yarn project, not part of
the root workspaces.

- Ship a change: run `alameen/dev/app.sh` from the repo root. It builds, publishes when the app changed,
  flags the app pre-installed (new workspaces get it on creation) and installs it on every workspace still
  on an older version. `alameen/dev/app.sh --check` only reports. A feature PR leaves `version` in
  `package.json` alone: a dev stack publishes a derived `x.y.z-dev.N` above the last version it published
  (`alameen/dev/app-version.mjs`), and only the release bumps `version`, once. The box and the desktop shell
  take released versions only.
- Never change a key passed to `uid()` in `src/ids.ts`, and never rename or remove a field in one version
  (add, migrate, then drop in a later version). `yarn test` snapshots every id and fails on a change.
- From the repo root, preview `node alameen/dev/app-tests.mjs origin/develop --plan`, then drop `--plan` to run the affected tests. Use the merge base for a branch that has fallen behind.
  The `alameen-app` job keeps lint, types, imported tests and file-based contracts. Manual CI, unknown inputs and removed sources keep full unit coverage. Locally review uncertain inputs before running tests. Use `yarn test` in the app for an explicitly requested full run.
- Vivia: `src/vivia/sayable.ts` says, for every field of Listing, Property, Media, Post and Listing Q&A,
  whether Vivia may say it. A new field on any of them fails `yarn typecheck` or `yarn test` until it is
  classified there. Anything that hands her data goes through `viviaQuery` and `buildViviaContext`
  (`src/vivia/context.ts`), never its own query.
- Media files: the `media-file` function hashes every upload, destroys a second copy of the same bytes (the
  app role can destroy Media and nothing else, since only a destroy deletes a stored file) and makes photo
  thumbnails with `sharp`. sharp is a production dependency loaded at run time (`src/media/thumbnail.ts`),
  never bundled; `yarn test` fails if the bundle inlines it.
- Photo gallery: the فيفيا tab of a Listing has a معرض الصور widget (`src/front-components/listing-gallery.front-component.tsx`)
  showing the listing's public photos as thumbnails by shot, right to left; a click opens the full photo.
  It calls `POST /s/listing-gallery` with `{ listingId }` (`src/logic-functions/listing-gallery.logic-function.ts`),
  which reads the listing's PHOTO media with visibility عام and a checksum (a photo shows once media-file has hashed it, a few seconds after upload) and returns them through `galleryPhotos`
  (`src/media/gallery.ts`: no paper scans, shot order from `src/media/shots.ts`, the full photo stands in
  until media-file has made a thumbnail). A listingId that is not a UUID gets `{ photos: [], error }`.

## Make it ours

`src/logic-functions/make-it-ours.post-install.ts` runs after every install and upgrade and brings Twenty's
own metadata to `src/make-it-ours/state.ts`: Opportunity off (rows kept), Company shown as مكتب/المكاتب
with its sales fields off, Arabic labels for People and Tasks, Twenty's Opportunity and fields cards off the
record pages, and Twenty's menu items replaced by the app's (`src/navigation-menu-items`). It reads first
and writes only the difference. Every run also trashes Twenty's untouched sample records under an hour old
(`src/make-it-ours/prefill.ts`), so a removal that failed is retried; `alameen/dev/app.sh --check` warns
about samples still live. `app.sh` trashes Twenty's sample workflow "Create company when adding a new
person" with a workspace API key (only while Twenty made and last changed it). Twenty's dev seed writes that
same workflow id, so a workspace made by that seed has its copy trashed too: accepted. The dev stack no
longer uses that seed: `alameen/dev/up.sh` makes the workspace عقارات الأمين through Twenty's sign-up, the
way production gets one, and `alameen/dev/seed.mjs` adds our small Arabic sample.
`alameen/dev/app.sh --check` (read-only, makes no API key) runs make-it-ours as a dry run to report drift;
`app.sh` fixes drift. Uninstalling the app does not undo any of it.

- The اليوم page is the page layout `pageLayout.today` (`/page/<id>`, the id differs per workspace). It holds
  one widget, القرارات (see Decisions below); a new kind of item on it is a decision, not a widget.
- `CALL_ASSIGNEE_EMAIL` (app variable, set per workspace in Settings, Applications) names who gets the
  freshness call tasks; an upgrade keeps the value set there. A call task whose assignee someone cleared
  gets it again on the job's next daily run (06:00). `LEAD_ASSIGNEE_EMAIL` does the same for the lead
  reminders (06:15); the dev seed sets it to Mohamed.
- The app role (`src/roles/default.role.ts`) has DATA_MODEL (object and field updates) and LAYOUTS
  (record-page cards and workspace menu items), plus soft delete on Company, Person, Opportunity and
  Dashboard for the sample records. No WORKFLOWS, no destroy, and not canUpdateAllSettings.

## Events (الأحداث)

`src/command-center` holds the command center's module contract (#85): a module declares its events (a payload
type with its version `v`, the record it is about, where it comes from, an Arabic line), its health functions
and every `object.field` its jobs write. `crm.module.ts` is the only module so far. Every event is a row of
opsEvent (الأحداث in the menu), written only by `emit()`: 200 rows a request, an id from the type, the record
and a dedupe key, so a replay or a rerun leaves one row. People's edits come in through five database-event
functions (`crm-*.logic-function.ts`), each on one event and, for an update, only the fields it reports, their
settings taken from the contract; match-recent, match-nightly and listing-freshness emit their own events in
the run. `manifest.spec.ts` fails when a trigger is undeclared, listens to opsEvent or to anything in a
module's `writes`, or when the code writes an object the list leaves out. Each trigger run is a node process in
the worker, so a bulk create of people, listings or wishes (a CSV or API import) lifts the worker by about 600 to 1000
MiB for about 5 s (measured B17, `.claude/skills/verify/features/events.md`); jobs never cost that. Mohamed accepted
that burst on 2026-12-10 over moving the created events to a 1-minute job (#85): imports are rare and short, and
the created events stay live.
Field `eventType`, not `type`: Twenty reserves that name.

## Decisions (القرارات)

The اليوم page is one ranked queue of what the business waits on a person for (#85 slice 2): a module's
`decisions` (`src/command-center/contract.ts`) say, per type, how to read every open item (`read`), how to
settle one (`approve`, a write guarded on the state it was read in; false means someone settled it first), the
Arabic labels and a base urgency. `src/decisions/queue.ts` merges every module in `registry.ts`, hides what a
`decisionMark` says to hide, and ranks with `src/decisions/rank.ts`: score = money weight x urgency, money
weight 1 + log10(1 + EGP / 100,000) (1 when unknown or another currency), urgency the type's base x (1 + days
overdue, at most 14, / 7). The top 50 and the total come back from `POST /s/decisions` (a body `limit` returns
more, for verify); `POST /s/decisions/act` approves, skips (until the item's version changes) or snoozes one by
its key `module.type.recordId`, with the `version` the row showed: if the item changed since, it answers
`ok: false` and the front reloads. An item's version is never empty (Twenty stores '' as null). Skip and
snooze are one `decisionMark` row per key, by an id from the key; a mark the person deleted is restored by the
next skip or snooze. The CRM's call approve confirms the listing in one write (UNCONFIRMED to AVAILABLE with
the new lastConfirmedAt, or only the date), then closes the task. The row's lateness counts local calendar days. The widget is
`src/front-components/decisions.front-component.tsx`. The CRM's five types (owner call, second owner call, new
match, due follow-up, suspected broker: أيوه سمسار writes brokerStatus BROKER, a person's click) are in `src/command-center/crm/decisions.ts`; the old three tables and their views are gone. اتابعت also logs the
follow-up as a Call (see Lead lifecycle). The lead lifecycle adds four (`src/command-center/crm/lead-decisions.ts`):
عميل ساكت and لسه ساكت (approve كلمته: a Call, then the task DONE), نقفله ضاع؟ and معاد النهارده (no approve).

## Lead lifecycle

B6c (#56, #57, #58, #61). A Person gets المعاد المحجوز (bookedAt: the buyer's booked call or the seller's booked
shoot, the stage says which), كلمنا إمتى (firstMessageAt), أول رد مننا (firstReplyAt) and سرعة أول رد (replySpeed,
derived). The job lead-lifecycle (daily 06:15, `src/jobs/lead-lifecycle.ts` pure, the logic function the I/O)
keeps no chain state of its own. Contact is a Call at or before now whose outcome is not مردش or رقم غلط, or a
question the lead asked; a past follow-up or booked time counts as the start of a period too, and one in the
future pauses the chain. A stage move starts a new period (the stage is in the task ids). Per stage
(`CHAIN`), a quiet lead gets a عميل ساكت task (LEAD_NUDGE) 1 to 3 days after the period starts, لسه ساكت 2 to 4
days after that, and نقفله ضاع؟ 7 to 14 days after that; each task's createdAt is the clock of the next. The
job never writes a stage: Mohamed sets ضاع himself, and the next run marks the open tasks of an ended period
DONE. A task someone trashed stays trashed and counts as its step. SPAM (a lost reason) stops every reminder and
follow-up. Inbound leads (not احنا كلمناه) created since 2026-12-10, or with كلمنا إمتى filled, get a reply
speed: في ٥ دقايق when our first call (any outcome) came within 5:00, متأخر after that, مفيش رد when there is
none 5 minutes on; أول رد مننا is filled from that call only while empty. Views: تذكيرات العملاء (Tasks),
المواعيد, سرعة الرد (kanban) and ضاعوا ليه (kanban, counts in the column headers) on الناس, اعتراضات on
المكالمات. The objections chart is made once in Twenty's Dashboards (a bar chart on Calls grouped by
اعتراضات سمعناها, whose group-by splits a multi-select). Events: crm.lead.reminded (one per step per period)
and crm.lead.first_reply (once per person). A second run on the same data writes nothing.

Adding a source is one entry in a module's `decisions` (or a new module in `MODULES`): `read` returns the open
items and `approve` is `{ label, run }`, the guarded write, or `null` for a type with nothing to approve (the
button is then not drawn); list every `object.field` it writes in the module's `writes`. The Vivia module's
`listing.notReady` is one: it reads the checklist the readiness triggers keep on the listing (`viviaReady`,
`viviaMissing`), never Vivia's events, and has no approve. Shadow replies are still a hook: a module of their
own in `MODULES` when they merge.

## Pulse (النبض) and جديد

Under القرارات on اليوم, النبض is a RECORD_TABLE widget over `views/pulse.view.ts`: opsEvent, newest first. A module
declares `pulse: 'shown' | 'private'` in its contract and the view's filter is made from the shown modules, so a
private module's events (Vivia's listings and properties) and those of a module that has not said `shown` never
show; `manifest.spec.ts` checks it. Pulse hides private modules only on اليوم: الأحداث shows every event, and vivia declares no events today. Twenty's own table is live through its event stream, so a CRM change shows
within seconds with no code of ours.

جديد, below القرارات and حصة النهارده, is the front component `new-listings.front-component.tsx`: the listings made or listed in
the last 48 h that this user has not opened, newest first (`POST /s/new-listings`, rules in `src/pulse/new-listings.ts`).
It hears Twenty's event stream for listings and listing views (`src/pulse/live.ts`), reloads on each event, and reloads when its next card passes 48 h. The components call the app's routes through `front-components/app-route.ts`, which renews the 30 minute app token on a 401. A card or the شافه
widget on the listing's page posts `POST /s/new-listings/seen`, which writes one `listingSeen` row per (listing,
user), the user taken from the route's own access token. The Listings index sorts newest first. The 48 h "new"
badge on the board is not built (it needs a field a job flips).

Hooks, not built: a desktop notification for a listing from the realtor line (#90, B18) reads the same
`listing.created` events and plugs in next to the strip; the morning brief (slice 7) reads the strip's route.

## Running now (شغال دلوقتي)

B17 slice 4's "Now" list (#101). Every module's contract declares its `jobs` (`src/command-center/contract.ts`):
an Arabic label, what it runs (a logic function's universalIdentifier, or a named process outside Twenty), its
lane (`hidden` for the per-edit triggers: too short for a card, and never tracked), whether it can `stop`, and
its `heartbeatSeconds`. The `system` module (النظام, private) holds what runs outside Twenty: the box's
alameen-backup timer and the desktop shell's sidecars. `manifest.spec.ts` runs `unregisteredJobs()`
(`src/command-center/jobs.ts`) on the real build and repo: every cron or trigger function and every process that
`src/command-center/processes.ts` finds (systemd units written by `alameen/server/*.sh`, the files in
`packages/alameen-desktop/sidecar/`, the sidecars `src-tauri/src/sidecar.rs` spawns, each `*.mjs` directly in `packages/alameen-desktop/jobs/`, the
Facebook group watcher, which is the groups module's `watcher` job) must be exactly one job, and
every job must run something that exists. `jobs.spec.ts` plants an unregistered cron function, sidecar file, desktop
job file, timer and spawn and sees each caught.

`trackedFunction(module, key, handler)` (`src/running/track.ts`) builds every shown job's function: it returns
the `universalIdentifier` (from the job's contract) and the wrapped `handler` to spread into
`defineLogicFunction`, so a function cannot be tracked as another job. manifest.spec loads every logic function
file and fails when a shown job's function was not built this way (`untrackedJobs()`, planted in `jobs.spec.ts`),
and when a `stop: true` job's file and the src files it imports never read `stopRequested` or call
`throwIfStopped`. It keeps one `jobRun` row (التشغيلات, not
in the menu) per job, or per listing or post for post-upload and post-publish, under an id from the job, so a new
run overwrites the last one (a nightly job keeps one row; a per-record job keeps one row per listing or post it
ever ran on, and nothing deletes those): RUNNING at start (restored from the trash first), the job's step line and progress at most once every 2 s (the
last one always written), a beat (`heartbeatAt`) only when nothing was written for heartbeatSeconds (every write
carries heartbeatAt), then DONE, STOPPED or FAILED with the error, which is rethrown. Every write after the start is guarded on the run's
startedAt, so an older overlapping run never writes over a newer one. A tracker write that fails is logged and
never fails the job. listing-readiness and media-file are tracked on their nightly run only.

The widget `running-now.front-component.tsx` sits between جديد and القرارات. `POST /s/running` answers every
RUNNING row and the FAILED or STOPPED ones of the last 10 minutes, each with its job's spec; a row of a job no
module declares is still shown, under its own name. The widget hears jobRun on Twenty's event stream, with no
polling: it reloads after events and on reconnect, at most once every 3 s (the last event is always followed by a
reload), and counts an event on a run as that run's beat the moment it hears it; a one-second tick only ages the
heartbeats. A RUNNING run with no beat for twice
its heartbeat shows red (مش بيرد), with no أوقف (the stop route refuses it too): its process was killed or the
function hit its timeoutSeconds, so it never wrote how it ended and its row says RUNNING for good. It leaves the
lane 10 minutes after its last beat, like a FAILED or STOPPED run after it ends. The numbers: every tracked function
beats on the default heartbeatSeconds of 2 (`DEFAULT_HEARTBEAT_SECONDS`), so a running job writes about once every
2 s (one Redis event of about 4 KB kept 4 h: about 7 MB for an hour-long run), a killed run turns red 4 to 5 s
after its last beat (twice the heartbeat, then the next one-second tick), and each open اليوم tab calls
`/s/running` at most once every 3 s while jobs run. Stop is cooperative and for this run only: أوقف shows on a job with
`stop: true` (match between batches, person-merge between clusters, broker between 200-person writes,
post-upload between files), `POST /s/running/stop { id, startedAt }` writes stopRequestedAt and the user's name
on that run only if it is the run the person saw and still running, and the job ends STOPPED at its next check.
The next scheduled tick runs again as usual; a kill switch keeps a job off (Health and switches, below). A job
that finished before it looked is DONE. match-nightly takes `holdSeconds` (at most 60) for verify.

A process outside Twenty plugs in the same way: register it as a `{ process: '<name>' }` job (in `system`, or its
own module), and have it write its jobRun row through the REST API in the same shape: id uuidv5 of
`jobRun.<module>.<jobKey>` under the app id, status RUNNING with startedAt and heartbeatAt, a beat every
heartbeatSeconds that reads back stopRequestedAt, then DONE, FAILED or STOPPED with finishedAt. The group watcher
and Vivia's chat are not built and not registered; each lands with its job entry and the discovery path that
finds it.

## Health and switches (صحة الأقسام)

B17 slice 5 (#85 slice 4's second half). Every module's contract now says how to tell it is alive and what a person
can switch off (`src/command-center/contract.ts`):

- `health.jobs`: the job keys whose last run says the module is alive, each with `quietMinutes`, how long it may go
  without a finished run. Only scheduled jobs and outside processes belong there (a trigger's silence says nothing);
  a five-minute cron gets 30, a nightly one 1560 (26 h). manifest.spec checks that the health jobs' functions are exactly
  the app's cron functions, and that each quietMinutes matches its cron pattern.
- `switches`: kill switches, each a label and the module's jobs it stops. `contractProblems()`
  (`src/command-center/jobs.ts`) fails manifest.spec when a health or switch key names no job of its module, or a
  switch names a job that runs a process (only a logic function runs through the tracker that enforces it).

Switches now: النشر التلقائي (`posts.autoPosting`: post-publish, the only job that sends anything out; post-upload
only makes media and drafts inside Twenty), فيفيا (`vivia.vivia`: the readiness triggers and media-file), المطابقة
(`crm.matching`: match-recent and match-nightly). A switch's state lives in `opsSwitch` (مفاتيح الإيقاف, not in the
menu): one row per switch under the id uuidv5 of `opsSwitch.<module>.<key>`, made on its first flip; no row means
on. Each flip rewrites the row's `version`, and a flip carries the version the person saw (null for a switch never
flipped), so a stale page cannot undo someone else's flip. A trashed row reads as never flipped and is restored
before it is written.

Enforcement is in `trackedFunction` (`src/running/track.ts`): a job a switch covers reads those switch rows (one
query by id) on every call, the hidden lane and calls `only` turns away included. While one is off, the handler
never runs: the function returns `{ paused: '<module>.<key>' }`, logs one line, writes no jobRun, and calls the
job's `onPaused` (post-publish puts the PUBLISHING post back to a draft with why, so it returns to اليوم and can be
published again once the switch is on). A switch read that fails throws, so the function fails visibly: a kill
switch that let the job run when it could not be read would not be one. Runs in flight: turning a switch off also
asks every RUNNING run of its jobs with `stop: true` to stop now (`stopRequestedBy` 'مفتاح: <label>'); a job
without stop finishes the run it is in, and its next run is refused. Turning it back on lets the next scheduled
tick or trigger run as usual; what a trigger missed while off waits for the job's nightly repair run, where it has
one.

`POST /s/health` answers `{ now, modules }`: per module its state (سليم ok, متأخر late, واقع failing, موقوف paused,
مش معروف unknown), each health job's last run and error, and each switch with who flipped it and when
(`src/health/health.ts` is pure, `io.ts` reads). A job is failing when its last run FAILED or is RUNNING and stopped
beating, late when no run finished within quietMinutes (a running, beating run counts as fresh), unknown when it
never ran, paused when an off switch covers it; a module is the worst of its jobs, or paused when every one is. A
module with switches and no health job (posts) reads paused or ok. `POST /s/switches/set { module, key, off,
version }` flips one, writing the caller's name from the route token. Both routes need the caller's role to read
jobRun and opsSwitch. A route writes with the caller's own role, so only a role that may update opsSwitch and jobRun
flips (`mayFlip`; the Admin today): `/s/health` answers `canFlip`, and the seats see each switch's state and
'المفاتيح دي لصاحب الحساب بس' instead of a button. A run that read its switch as on a moment before the flip, and
had not written its jobRun row yet, misses the flip's stop request and finishes that one run.

The widget `health.front-component.tsx` sits under شغال دلوقتي: one card per module with its chip, each health
job's 'آخر تشغيلة من …', and each switch as a شغّال / موقوف button. Turning one off asks a confirm in the card
first. It reloads on Twenty's event stream for jobRun and opsSwitch at most once every 3 s, with no polling; a
one-minute tick only turns a quiet job late.

Not in this slice:

- The backup: `system` declares `backup` (`box:alameen-backup`) as a health job, but the box script writes no
  jobRun yet, so it reads مش معروف ('لسه مبتبلغش'). The box script will write its row through the REST API under
  `system.backup`, in the shape "Running now" describes.
- AI spend against budget: no AI provider layer exists yet; it lands with it.
- Switches for the group watcher and ads: those modules are not built. Each adds its switch to its module when it
  lands; it is one entry.

## Facebook Page comments

An administrator connects the office Page from **الاتصالات → تعليقات الصفحة → وصّل الصفحة بفيسبوك**. The publishing status on the same card uses a different credential. Connecting comments leaves publishing unchanged.

1. In the Facebook app, configure Facebook Login for the workspace. Register the exact HTTPS redirect URI `https://<workspace-host>/s/facebook-return`. Use the host that resolves to this workspace. Exclude callback queries and authorization headers from proxy and request logs.
2. In **Settings → Applications → عقارات الأمين**, check the existing office `FB_PAGE_ID` before enabling sign-in. Changing this number changes the publishing destination too. Set `FB_COMMENTS_APP_ID`, the encrypted `FB_COMMENTS_APP_SECRET` and `FB_COMMENTS_REDIRECT_URI`. Leave `FB_GRAPH_URL` and `TEST_CONNECTION_ORIGIN` empty. Keep the app secret on the server. Operators do not enter tokens.
3. Configure the Page webhook separately at `https://<workspace-host>/s/page-comments` using the matching `FB_COMMENTS_VERIFY_TOKEN`. Enable the Page feed field. The sign-in callback and webhook serve different purposes.
4. The account holder opens the Facebook link, grants access to the office Page and returns to the original tab. Choose **اعرض صفحاتي بعد الموافقة**, check the Page name and ID, select it and confirm. If the window closes or consent is denied, cancel the attempt and start again. To renew revoked access, restore the grant in Facebook and repeat sign-in.
5. Recheck access after saving. If offered, choose **اشترك في تحديثات الصفحة** to subscribe to feed changes. Check again after reload. The app checks actual grants for `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content` and the Page management task. Reply access is reported separately. This flow does not request posting, messaging, advertising or reply access.

In **اليوم**, choose **راجع الرد المقترح** on a matched question to inspect the stored comment and proposed public answer. Each review checks the Page subscription and current listing facts. **هرد بنفسي** records manual takeover in the workspace. Neither action posts a reply or contacts the buyer. Approval and test delivery are available only in the local trial.

Local verification uses disposable accounts and a loopback provider. It cannot establish Facebook app approval, delivery of a real non-role comment or the account holder's consent. Those checks remain in #296. Never use production credentials in a local trial.

## Post helper (البوست)

#99: the brother drops his edited photos and videos on a listing's ارفع ملفات البوست field (its البيانات card and
the البوست tab). `post-upload` (`src/posts/upload-run.ts`, on that field) turns each file into a Media (متعدل,
داخلي), checks it against Facebook's specs as it streams (`src/posts/mp4-probe.ts` reads an MP4/MOV's index
without holding the file; `src/posts/specs.ts` holds the numbers) and writes the problems on the Media's
مشاكل فيسبوك, drops bytes already on file, empties the field, and gathers the new files into draft Posts
(`src/posts/draft.ts`: a video per post, photos ten to a post) whose caption is written from Vivia's context only
(`src/posts/caption.ts`), so no private field reaches a post. A draft is a بوست جاهز decision on اليوم (the `posts`
module in `MODULES`), with انسخ الكلام (the item's `copy`) and انشر على الصفحة: the approve moves the post to
PUBLISHING and `post-publish` (`src/posts/publish-run.ts`, on Post.status) sends it to the Page through the Graph
API (`src/posts/facebook.ts`), then records its link and flips its files to اتنشر and عام; a refusal puts it
back to a draft with Facebook's reason. Vivia reads only published posts. App variables FB_PAGE_ID and
FB_PAGE_TOKEN connect the Page (empty: publish says so and nothing changes); FB_GRAPH_URL is only for verify's
stand-in server. A decision's approve may answer a string, the reason it cannot go ahead yet.

## Groups (الجروبات)

B15 slice 1 (#77). Posts from the Facebook groups around Desouk come in through `POST /s/group-posts` with
`{ group: { link, name? }, posts: [{ postId, text, postedAt?, authorLink? }] }` (`src/groups/ingest.ts`, checked at the
edge, up to 500 posts). A Group (جروب, الجروبات) is made by its first post, under an id from its link, and each post is a
Group post (بوست جروب, menu بوستات الجروبات) under an id from Facebook's post id, so the same body sent twice creates
nothing: the answer is `{ created, skipped }`. A group
found only in the trash was removed on purpose: none of its posts are kept, and the answer adds `groupTrashed: true`. The only thing kept about a poster is their profile link (#49): no name,
no phone, and no Person is ever made or linked from a group post. No watcher yet: a later slice reads the groups and
calls the route; نرد إزاي (رد علني, رسايل بس by default since #100, متردش) and بنتابعه are already on the group.

group-sort (every 5 minutes at minute 2, `src/groups/sort-run.ts`) sorts at most 50 unsorted posts a run, oldest first,
into طلب, عرض, سمسار or كلام تاني. The sorter is the AI provider when the app variables `AI_BASE_URL`, `AI_API_KEY` and
`AI_MODEL` are all set (any gateway that speaks OpenAI's `/chat/completions` with a JSON answer, `src/groups/llm.ts`), and
the local rules otherwise (`src/groups/rules.ts`: Egyptian Arabic phrases, budgets such as ٥ مليون, 5م, مليون ونص and
500 ألف, types, the Area records' names, cash or installments, size). A model's answer is parsed at the boundary
(`parseSorted`), and a budget outside 1,000 to 10,000,000,000 EGP is dropped (a reversed range is put in order). Each
post is sorted and written on its own: one that fails, in the sorter or in its wish's writes, stays unsorted with مرات
الفرز اللي فشلت one higher and سبب فشل الفرز, is counted as `failed` in the run's summary and is tried again; the third
failure labels it كلام تاني with sortedBy `failed` (`gaveUp` in the summary), so it leaves the unsorted queue. A
request becomes a Wish (status شغال, no buyer, notes the post's link, name a short line such as «أرض في شارع الجيش لحد 5
مليون») with its WishArea rows, under ids from the post id; its top three offers come from `matchFit` against the live
listings and sightings, and the post gets its reply template (رقم سمسار when it asks for a broker, عندنا مطابق with
matches, مفيش مطابق without: "هسأل الناس اللي معايا"), the drafted reply with our WhatsApp link (`WHATSAPP_NUMBER`,
`https://wa.me/<number>?text=كود G-xxxxxxxx`; empty, the draft says the number is missing), its code G- and eight hex
digits of its id, and الرد مستني رد (مش محتاج when the group is متردش). The CRM's `wish.created` trigger reports each
wish; the groups module has no event of its own. The group's wishes match nothing in the match jobs: a Wish with no buyer
never gets a Match. Other labels record only what the sorter said; a listing post becoming a Sighting and a broker's an
Office come in a later slice.

On اليوم each open request is a طلب من جروب row (the `groups` module, private to النبض): the group and the wish, the
top matches or مفيش مطابق دلوقتي and the post's link, the budget as its money, due two hours after the post went up.
انسخ الكلام copies the draft; رديت (a write guarded on مستني رد) marks it اترد.

Plug your key: set the three AI_* variables in Settings, Applications, عقارات الأمين; the next run sorts with the model
(sortedBy reads `llm:<model>`). To measure first, `AI_BASE_URL=… AI_API_KEY=… AI_MODEL=… yarn groups:eval` runs the
51 invented posts of `src/groups/test-posts.json` through it and prints the confusion table; without the variables it
measures the rules (98% of labels, every request field right; `yarn test` fails the rules under 90%).

## Realtor line (B18)

B18 slice 1 (#90), the ask side. A realtor of ours (a Person whose سمسار؟ is وسيط معانا) sends an Arabic text to
the realtor line's WhatsApp number and gets an answer from the CRM. `POST /s/realtor-line`
(`src/logic-functions/realtor-line.logic-function.ts`) is WhatsApp's webhook: public, since Meta cannot send a
Twenty token, so Meta's `x-hub-signature-256` over the raw body is checked first (an empty WA_APP_SECRET refuses
everything). Then, per text message: the number must be WA_REALTOR_PHONE_NUMBER_ID, the sender's phone must
match exactly one live وسيط معانا (primary or additional phone, by `phoneKey`; anyone else gets no reply and no
event), the question is read by phrase rules (`src/realtor-line/ask.ts`) into one of four read-only tools
(`src/realtor-line/tools.ts`), and the reply is written in Arabic (`answer.ts`, at most 5 rows):

- عروض: open (متاح) listings filtered in code by type, area, rooms, deal and asking price, cheapest first, each
  with a link when APP_URL is set. The owner's name and phone show only on the asker's own listings (جابه is him).
- طلبات: active wishes by type, area and budget, never with their buyer.
- سعر المتر في شارع …: the p25 to p75 of the street's open sale listings when it has 3 or more, else the area's
  nightly median, else "مفيش داتا كفاية".
- عروضي: his own listings with status, days listed, opens (شافه), viewings and questions.

Every answer is one `realtor.asked` event (module `realtor`, private to النبض) whose id comes from WhatsApp's
message id: a webhook retry writes nothing and sends nothing. The event is written before the send, so a failed
send is logged and not retried. `GET /s/realtor-line` answers Meta's subscribe challenge for WA_VERIFY_TOKEN.
The card names are built from type, area and size; no record name, note or private price is ever selected.

B18 slice 2, listing intake by text. A realtor adds a flat on the same line, over one or more messages:

- A draft opens only on an add phrase: "عندي شقة للبيع", "معايا عرض", "ضيف شقة", "عايز أضيف". A flat described
  with no add phrase ("شقة ١٢٠م المنشية ٣ أوض ٢ مليون") is still a search. With a draft open, every message is
  facts unless it is plainly a question (عروضي, سعر المتر, or a search ending in ؟).
- The facts (`src/realtor-line/facts.ts`): deal, type, area, street, size, rooms, floor (الدور الرابع, دور ٤, أرضي),
  finishing, papers, price, owner name and phone. Each reply says what it got and asks the next missing one in the
  #44 checklist order (type, deal, area, price, size, rooms, floor, finishing, papers), then the owner's phone.
  Land skips rooms, floor and finishing. The realtor's own phone is refused as the owner's.
- Complete, it is checked against open listings (`dupes.ts`): same area and type, size within 5%, same rooms and
  floor where both are known, or the same owner phone. "هي دي نفس الشقة؟" names that listing as the listings tool
  shows it (type, area, size, price, link) and never why it matched; أيوه closes the draft, لا shows the card.
- The summary card, then "تمام": the owner (the one live person with that phone, linked and never edited; else a
  new person), the Property and an AVAILABLE Listing sourced by the realtor, each under an id made from the draft
  (`publish.ts`), then a `realtor.listed` event. A retry after a crash at any point creates nothing twice. "الغي"
  cancels; a draft idle 7 days is dropped.
- The draft is no record: it is the fold of the realtor's `realtor.intake` events, one per message, in the order
  WhatsApp says he sent them (`intake.ts`). Each holds the facts that message added, never the text. No reply or
  event line carries an owner's name or phone.

B18 slice 3, photos, video and a pin while adding (`src/realtor-line/media.ts`):

- A photo or video (with or without a caption) or a location pin is always intake: with no draft open it opens
  one. A caption is read as facts like any text.
- A photo or video is fetched from Graph the moment it arrives (Meta's download url lasts minutes; 16 MB cap) with
  WA_ACCESS_TOKEN, and kept as one RAW, INTERNAL Media with no listing yet, under an id made from the WhatsApp
  message id. Bytes already on file (B9's checksum, trashed included) are not stored again and the reply says so;
  a file that never arrives gets "ابعته تاني". media-file then adds a photo's thumbnail as for any upload.
- A pin sets the draft's latitude and longitude (a later pin replaces it); it is never asked for.
- Each reply lists "• صورة" or "• فيديو" for what came in; the card counts them (الصور: 5) and shows "الموقع:
  متسجل على الخريطة". A photo after the card sends the card again, and تمام publishes only what the card showed.
- تمام writes the pin on the Property and links the draft's media to the Listing and its Property, still
  internal. A media someone already put on a listing is left there. A cancelled draft's media stay, unlinked.

Plug your key here (Settings, Applications, عقارات الأمين):

- WA_REALTOR_PHONE_NUMBER_ID: WhatsApp Manager, the line's number, its Phone number ID.
- WA_ACCESS_TOKEN: a System user token with whatsapp_business_messaging.
- WA_APP_SECRET: the Meta app's App secret (App settings, Basic).
- WA_VERIFY_TOKEN: any secret word; type the same in the app's WhatsApp Webhook settings as Verify token.
- APP_URL: the workspace's address, for the links in replies.
- Webhook URL in Meta: `https://<workspace host>/s/realtor-line`, subscribed to the `messages` field.
- WA_GRAPH_URL stays empty (Meta's graph.facebook.com/v21.0); verify points it at a stand-in.

## Leads and matches

Person gets buyer and seller stages, source, seriousness, follow-up date, lost reason and a seller's asking
price (shown on the العميل tab, since Twenty's own fields card leaves app fields out). The kanban views
المشترين and البايعين on People group by stage. A Wish (طلب) has its areas as WishArea rows: a plain
one-to-many, because Twenty 2.9 cannot install a junction setting together with its new junction object.

`src/jobs/match.ts` holds the rules (pure, tested in `match.spec.ts`); `src/jobs/match-run.ts` reads and
writes. match-recent (every 5 minutes) handles what changed in the last 15 minutes: listings, sightings and
their Properties (area, type, size) on one side; wishes, their areas and their buyers (a buyer back from
ضاع) on the other. match-nightly (03:47, off the five-minute ticks) runs everything. Each Match id is
`uid('match.<wish>.<offer>')`, so a pair is matched once, ever; a create that meets an id the other job
made in between counts it as done. Planning never builds wishes x offers: offers are bucketed by deal type
and area, and each wish reads only its areas' buckets. Matches are served round-robin by buyer, then by
wish, in batches of 1,000, until the run's limit (nightly 5,000, five-minute 1,000) or 80% of its timeout;
the summary reports what is left as `deferred`. The limits guard Redis, not time: every created record
leaves about 4 KB of event payload in Twenty's finished-job history for 4 hours, and 62,750 at once filled
the dev stack's 128 MB Redis. Measured at 251 wishes x 250 listings: the nightly run created 5,000 in 3.1 s
(Redis 85 to 103 MB), and reads plus planning with nothing to create take 0.7 to 1.0 s.

Dismissing a Match: set its status to اتشالت, or delete it. A deleted Match goes to Twenty's trash, which
Twenty purges after a while, and a purged pair would match again; so the next run takes a trashed Match out
of the trash with status اتشالت (DISMISSED), where no purge reaches it. It stays off اليوم and still shows
on the buyer's page. A Match whose wish, buyer or offer is in the trash too stays in the trash. Left open:
a Match destroyed from the trash view within the five minutes before the next run is matched again.

A buyer gets one Match per offer: when two of their wishes fit the same listing or sighting, the first one
planned gets it, and a pair already matched from another wish (trashed ones included) gets no new one.

### Offered log (الترشيحات, #65)

A Proposal (ترشيح) records a listing proposed to a buyer: when (اترشح يوم) and their answer (رده: لسه مردش,
مهتم, مش مهتم), with a note. It is logged three ways: اتعرضت عليه on a new match in القرارات logs it at once;
a match moved to اتعرضت عليه, مهتم or مش مهتم on its own page is logged by the next match run, dated when the
match last changed, with the answer its status stands for; and anyone can add one by hand from the menu, the
listing's الترشيحات tab or the buyer's العميل tab, for an offer made outside a match. A Proposal's id comes
from its match (`uid('proposal.match.<match>')`), so a double click or a rerun logs one, and one a person
trashed is not made again. The match jobs read every live proposed pair: a buyer is never matched again to a
listing proposed to them, and a NEW match whose listing was proposed by hand turns OFFERED so اليوم stops
asking. Other buyers still get the listing. The answer is the person's: no job changes a Proposal once it is
made. A Proposal made with New has no name until the next match run names it "buyer ← listing". Sightings are
not logged: the log is of our listings. A Proposal deleted to the trash no longer blocks the pair.

Money in another currency is never read as "no budget" or "no price": a wish whose budget (or an
installments buyer's down-payment cap) is in another currency matches nothing, and an offer priced in
another currency matches marked بعملة تانية (OTHER_CURRENCY).

Why a cron and not a database-event trigger: a burst of 200 new listings started 200 node processes in the
worker (local driver, 20 at a time), adding about 720 MB to the worker's memory (measured twice, B6a). The
plan's limit was 600 MB. The trigger itself worked and lost no event.

No indexes on the new Person fields: Twenty 2.9 refuses an index on a field another app owns. Measured at
10,000 people, the board and follow-up filters take 0.9 ms and 2.4 ms in Postgres without one.

## Calls and brokers

A Call (مكالمة, menu المكالمات) belongs to a Person and records the channel, the outcome, how they felt, the
script, offer and funnel versions (free text, so a new script needs no release) and a recording link. It shows
on the Person's العميل tab under مكالماته, and اعتراضات سمعناها (objections heard, #58) lists what the lead
objected to. A person logs a call, or answers اتابعت or كلمته in القرارات, which log one named متابعة من اليوم.
The lead-lifecycle job reads calls as contact and never writes one; a call moves no stage.

Person also gets بيسأل كتير, ساكن فين (here or abroad), يعرفنا؟ (warm or cold), محتاج الفلوس قبل (a
seller's date) and سمسار؟, a person's decision: سمسار, مش سمسار or وسيط معانا (our realtor, #89). A Listing gets
جابه, the Person who brought it.

`src/jobs/broker.ts` holds the broker rules (pure, tested in `broker.spec.ts`); `src/jobs/broker-run.ts` reads
and writes. Each poster's Sightings of the last 365 days, leaving out صفقة لينا and ترشيح, give بوستات
شفناها, عقارات مختلفة and جروبات (the `<id>` of `facebook.com/groups/<id>`), and from the different properties
احتمال سمسار: 3 or more عالي, 2 متوسط, 1 ضعيف. A seller reposting one flat in many groups stays ضعيف. The
jobs write only those four fields and never سمسار؟, so a person's decision is never overwritten. broker-recent
(every 5 minutes, one minute after match-recent) recounts the posters of Sightings changed in the last 15
minutes, trashed ones included; broker-nightly (03:17) recounts everyone, which also clears people whose posts
left the window. A cron and not a database-event trigger for the reason under Leads and matches. Writing
the counts bumps the Person's updatedAt, so match-recent re-reads those people; it only re-plans their wishes.

office-nightly (03:27) writes ظهورات شفناها on each Company: the posts, by the same rules, of the people whose
company it is, counted from the Sightings and not from the people's counts, so it never waits for broker-nightly.
An office with no counted post gets an empty value, never 0, and one whose posts left the window is reset. The
field is job-only: a hand edit is overwritten by the next night. Writing it bumps the Company's updatedAt; nothing
reads that today.

The view السماسرة on الناس lists people marked سمسار and the undecided ones at عالي. Vivia will call
`onBrokerList()`: the person's decision first, then the office's relationship (شريك never, محظور always), then
عالي.

## One person per phone (#64)

People who share a phone are one person. `src/jobs/phone.ts` turns a phone into a key (`+20` and the national
number; Arabic-Indic digits, spaces, a trunk 0, 00 or + read the same; a number that is not a plausible phone, a
landline without its area code or a placeholder has no key and never merges). `src/jobs/person-merge.ts` (pure) clusters live people by any shared key, keeps the
oldest (smallest id on a tie), and plans what the keeper takes: an empty field filled from the oldest duplicate
that has it, phones, emails (into additionalEmails only), lists and links unioned, true over false, سمسار over any
other broker decision, and every other differing value reported as a conflict. The fields jobs recompute
(COMPUTED_BY_JOBS) are left to them. More than five
people on one phone are reported, not merged. `src/jobs/person-merge-run.ts` does it, one cluster at a time:
the keeper patch guarded on the updatedAt it read (a person edited meanwhile waits for the next run), a Note on
the keeper under a fixed id with the conflicts, every reference to the duplicate moved to the keeper 200 rows at
a time (trashed rows too; the relation list is read from the metadata, so the Timeline, Notes, Tasks and Files
morph targets and any new relation are covered), a re-read that throws if anything still points at it, the
crm.person.merged event (a failed write stops the cluster), then اتدمج في on the duplicate and the trash, both
guarded on its updatedAt. A cluster with anyone saved in the last 3 minutes waits; one that fails is reported and
the run goes on. Twenty empties the trash after 14 days, so the keeper and the Note hold every value. Nothing is
destroyed by the merge, and a run killed at any step finishes on the next one. Twenty's own mergePeople is not used: it skips the morph relations and
destroys the duplicate. person-merge-recent (every 5 minutes at minute 3, 8, …) covers people changed in the last
15 minutes and whoever shares a phone with them; person-merge-nightly (03:07) covers everyone and moves anything
that reached an already merged person to the person it went into. Undo by hand: take the shared phone off the
keeper, restore the duplicate from the trash and clear its اتدمج في.

## Deals and viewings

A Viewing (معاينة) is a buyer seeing a property, in person or by video, with one realtor; anyone else who
went is free text. A Deal (صفقة) is a sale or rent we brokered. Its two sides are fields on the Deal itself,
not rows: the buyer's and the seller's commission, each a percent of the sold price (1 by default) or an
agreed amount, which wins when set. A side at 0% with no agreed amount is a side we take nothing from. A rent
puts the tenant on the buyer side and the landlord on the seller side, and its sold price is per month.

Money paid is a DealPayment (دفعة) on the deal, added from the deal's الدفعات tab. Its purpose says what it
counts for: عمولة من المشتري, عمولة من البايع or عربون. It has no default, so a payment nobody labelled
counts nowhere and shows in الدفعات الناقصة until someone does. Proof goes on the Files tab.

The commission board and the five-minute `deal-money` job use `commissionMoney` in
`src/jobs/commission.ts`. The board writes the deal's commission and deposit fields after a save.
The job also updates shares and price indicators. It reads all live deals and payments and writes only
changed values. Allow up to five minutes for edits made directly on records, including moving a payment,
changing its side or restoring it from the trash.

Use `commissionTotals` for expected, collected and outstanding EGP. Outstanding adds the unpaid balance
on each side. A buyer's overpayment cannot settle the seller's debt. A side priced or paid in another
currency shows بعملة تانية and leaves expected empty. A fallen-through deal expects zero, so any receipts
appear as دفع زيادة.

`grossReceipt` counts positive EGP buyer and seller commission payments linked to a deal. Deposits,
partner payouts and shares never change gross receipts. A deal's expected commission is an obligation.
For dated receipts use the original DealPayment ID, deal, purpose, `paidAt` and current `amount`.
A board correction updates that amount in place. A reversal sets it to zero. The board appends each
change ID, timestamp and amounts before and after the change to `receiptHistory`. A retry reuses the
same change ID. The monthly report uses `datedReceipt` to restate the original Cairo payment month,
even if the correction happens later. History entries never count as payments. Direct edits in the
record editor bypass the board's history.

عمولة لسه ما اتحصلتش lists the deals that still owe commission, with the total in the footer. A closed sale
also counts in its area's median price per m² (nightly roll-up); the صفقة لينا sighting of the same property
is then dropped, so the sale counts once.

Decision for Mohamed: the realtor's share is taken from what stays with us after the partner office's share,
(buyer expected + seller expected - partner share) x realtor %. The partner share needs a partner office on
the deal; without one it is ignored.

Twenty 2.9 failed the whole install when the Deal page had a relation card for its payments (one-to-many to
an object created in the same install); the payments are a table tab instead, like the Property's price
history.

### Splits (#73, #71)

Before a listing goes to another office, the split is agreed and logged as a ListingShare (المشاركات مع
المكاتب) from the listing's المشاركات tab: the office, its percent of our whole commission (both sides; empty until
agreed, and an empty one fills nothing), the date and a note. The office's المكتب tab lists them too. When a Deal on that listing names that office as its
partner and leaves نصيب المكتب الشريك % empty, `deal-money` fills it from the newest share for the pair. The
same run fills an empty نصيب الوسيط % from the realtor's own نصيبه كوسيط % (on their Person's العميل tab:
Dad, the friend). Each fill is written once, while the deal's percent is empty, guarded on the deal's updatedAt as it
was read, so an edit afterwards (or one racing the run) always stays; set 0 to mean "no share" (an empty percent is filled again). The run also names an unnamed share
"office ← listing".

Money we pay a partner is a payment with purpose دفعنا للشريك. It is never commission collected: it fills
دفعنا للشريك and leaves باقي للشريك (the partner's share less what we paid, never below 0) on the deal, and
لسه علينا للشركاء lists the deals still owing a partner with the totals in the footer. Shares are private to
Vivia (B9's sayable map).

## Offer variables (المتغيرات)

A Variable (متغير) is one thing we change in the offer or the talk to see if it sells better: a viewing fee,
a script line, free photos for the seller (B12, #51, the vault's `04 Variables` notes). Before a test starts it
gets the rule that keeps it (نثبته لو), the rule that drops it (نلغيه لو) and the day to decide (نراجعه بعد);
its status goes فكرة, بنجربه, then ثبتناه or لغيناه, set only by a person. سجل التجربة is free text for what
happened along the way.

Which variables were live is recorded per Deal and per Call: a DealVariable or CallVariable row, added from
the المتغيرات tab of the deal or call page, with an optional note. The variable's page lists those deals and
calls in its الصفقات and المكالمات tabs and counts them in the footer, so keep or drop is judged from the
deals it ran on. A row is destroyed with its deal, call or variable. Twenty's trash does not cascade, so the
`variable-rows` job (`src/jobs/variable-rows.ts`, every 5 minutes) hides a row while its deal, call or variable
is in the trash and shows it again on restore; until it runs, a trashed deal still counts. Its only write is the
row's ظاهر. The تحت التجربة view lists the variables under test by the day to decide. Tables, not relation cards: a card of a
one-to-many to an object made in the same install fails it (see Deals).

## Reports (الفلوس and القمع)

Two standalone pages in the menu, right before Dashboards, made only of Twenty's chart widgets over live
records (B11, #50). There is no new object, field or job: the numbers are Twenty's own aggregates, so they
move the moment the deal-money job (money) or a person (funnel) changes a record.

الفلوس sums the Deal's money fields (what is still owed, expected and collected per side, the deposit, the
partner offices' and the realtors' share), the still-owed commission per stage, deals per collection status
and, over DealPayment, the commission that came in each month. A fell-through deal is left out of every
sum. القمع counts people per buyer and seller stage (in the select's own order, which is the funnel's
order), calls by outcome, viewings by status, and wishes and properties per area. The page layouts are
`src/page-layouts/money.page-layout.ts` and `funnel.page-layout.ts`; `charts.ts` holds the chart helpers.
`manifest.spec.ts` checks that every chart names only fields of its own object.

The النسب widget on القمع does the division: `POST /s/funnel-rates` counts people per stage and calls by outcome
(one request of aliased `totalCount`s, with the caller's role) and the front component shows the close rate (booked
over booked plus not interested, marked as thin under 30 decided calls) and the share who moved on from each step.
There is no stage history, so a person counts as having reached every step up to their current stage; lost people
count only toward the first step (`src/jobs/funnel-rates.ts`).

The الهدف الشهري widget at the bottom of الفلوس sets this month against the MONTHLY_TARGET setting (commission in
EGP a month; empty means no target): `POST /s/monthly-target` reads, with the caller's role, live deals, this
month's commission payments and calls, and the front component shows what came in against the target and the pace
it needs by today, this month's deals and calls, and the target worked back into deals (at the average expected
commission of a live deal), booked calls (at bookings per deal so far) and decided calls (at the close rate). The
month is the calendar month in Cairo time (`src/jobs/monthly-target.ts`).

Not here yet: per-ad results and who handled a lead. See `.claude/skills/verify/features/reports.md`.

## Arabic and English

Keep Arabic labels and help in the app definition. Add the English text to
`packages/twenty-server/src/engine/core-modules/i18n/alameen.json` in the same change.
Use the entity’s universal identifier as the outer key and its exact Arabic text as
the inner key. Put select labels under the field identifier. Keep option values and
identifiers stable. Run the app tests from a full checkout so the packaged manifest
is checked against the catalog.

In front components, call `const { t, locale, dir, en } = useOfficeLanguage()`.
Use `t('بيع', 'Sale')` for interface copy, `style={{ ...styles.root, direction: dir }}` on the container and `locale`
for formatting. Keep names, areas, notes, and other record text in `<bdi>`.
Translate a label before combining it with a value. For server messages and
Decisions, keep the original values isolated and add the matching English copy in
the widget’s message map. Verify that a name identical to a label survives.

The verification login starts in English. Match the English interface exactly
and keep Arabic sample names unchanged. Use the Arabic session for RTL checks.
The language step restores English after testing the same records in both languages.
