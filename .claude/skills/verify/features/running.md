# شغال دلوقتي (Running now)

B17 slice 4's "Now" list (#101): what the system is doing right now on اليوم, and a way to stop it. Steps live in `running.mjs`; `today.mjs` holds the page helpers.

## Sub-features

- `contract` every module's `jobs` (`src/command-center/contract.ts`) names each background job: its Arabic label, the logic function or outside process it runs, `lane` (hidden for per-edit triggers), `stop` and `heartbeatSeconds`. manifest.spec fails when a cron or trigger function, a box timer or a desktop sidecar is not exactly one job (`src/command-center/jobs.ts`, `processes.ts`; the planted cases in `jobs.spec.ts`).
- `tracker` `trackedFunction()` (`src/running/track.ts`) builds every shown job's function (its universalIdentifier comes from the job): one `jobRun` row per job (per listing or post for post-upload and post-publish), RUNNING at start, step lines at most one every 2 s, a beat when nothing was written for heartbeatSeconds (2 by default), then DONE, STOPPED or FAILED with the error. listing-readiness and media-file are tracked on their nightly run only.
- `card` the widget between جديد and القرارات: label, step line, a progress bar when the job knows how far it is, "آخر نبضة من N ثانية", the start time. Red with مش بيرد when a RUNNING run has not beaten for twice its heartbeat, red with the error when FAILED, grey when STOPPED; FAILED and STOPPED stay 10 minutes. "مفيش حاجة شغالة دلوقتي" when empty. A run of a job no module declares still shows, under its own name.
- `stop` أوقف shows only on a job with `stop: true` (match, person-merge, broker, post-upload) while RUNNING and not asked yet. `POST /s/running/stop { id, startedAt }` writes stopRequestedAt and the user's name only on that run (same startedAt, still RUNNING, not asked yet); the card says بيوقف… until the job sees it at its next check and ends STOPPED. The next scheduled tick runs as usual.
- `live` the widget hears Twenty's event stream for `jobRun` (`src/pulse/live.ts`) and reloads on each event and reconnect; a one-second tick only ages the heartbeats. No polling.

## How to get to it (user POV)

- Sign in, open اليوم. Under جديد, شغال دلوقتي lists the jobs running now as cards. A five-minute job shows for a second or two every five minutes; a nightly one for minutes. Pressing أوقف on a match run turns the card to بيوقف… and then grey.

## Driving it with verify.mjs

- `running-stop`: اليوم open, a window marker set; match-nightly run through the API with `holdSeconds: 60` (it waits first, one stop check a second); its card shows live with "مستني N من 60 ثانية (تجربة)" and أوقف; أوقف turns it to بيوقف… then grey STOPPED with no reload; the function answers `{ stopped: true }` and the row reads STOPPED with the verify user as stopRequestedBy.
- `running-dead`: a RUNNING jobRun of an undeclared job (`crm.verifyProbe`) with heartbeatAt 5 minutes ago, written through GraphQL: its card shows live, red, مش بيرد, under its own name, with no أوقف.
- `cleanup-running`: soft-deletes the probe row; no probe card is left.

`--only sign-in,running-stop,running-dead,cleanup-running`.
