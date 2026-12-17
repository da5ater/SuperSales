# صحة الأقسام (Health and switches)

B17 slice 5 (#85): whether each module ran lately, and the kill switches that keep a module's jobs off. Steps live in `health.mjs`; `today.mjs` holds the page helpers.

## Sub-features

- `contract` every module's `health.jobs` names the jobs whose last run says it is alive, each with `quietMinutes` (five-minute crons 30, nightly 1560), and its `switches` name the jobs each switch stops (`src/command-center/contract.ts`). manifest.spec fails when a key names no job of its module, a switch names a process, or a quietMinutes does not match its cron.
- `card` the widget under شغال دلوقتي: one card per module (العملاء والعروض, فيفيا, الصفقات والفلوس, البوستات, الجروبات, خط الوسطاء, النظام) with a chip سليم / متأخر / واقع / موقوف / مش معروف, each health job's "آخر تشغيلة من …" and its error. The backup reads "لسه مبتبلغش" until the box reports it.
- `switch` each switch is a شغّال / موقوف button with who flipped it and when; off asks a confirm in the card first ("هيقف … ومش هيشتغل لحد ما ترجعه"). `POST /s/switches/set { module, key, off, version }` refuses a stale version.
- `enforce` a job a switch covers answers `{ paused: '<module>.<key>' }` without running, every call; turning a switch off asks every RUNNING run of its stop-able jobs to stop (`stopRequestedBy` "مفتاح: <label>"). With النشر التلقائي off a publish click goes back to a draft.
- `live` the widget hears Twenty's event stream for `jobRun` and `opsSwitch`, reloads at most once every 3 s; a one-minute tick turns a quiet job late. No polling.

## How to get to it (user POV)

- Sign in, open اليوم. Under شغال دلوقتي, صحة الأقسام shows a card per module. Press شغّال next to المطابقة, confirm, and matching stops until you press موقوف again. Only the Admin gets the buttons; a seat sees each switch's state and 'المفاتيح دي لصاحب الحساب بس'.

## Driving it with verify.mjs

- `health-card`: اليوم open and live; a card with a known chip for each of the seven modules, the backup's "لسه مبتبلغش", and the المطابقة switch.
- `switch-stops-run`: match-nightly run through the API with `holdSeconds: 30`; المطابقة off in the widget through its confirm; the run ends STOPPED with stopRequestedBy "مفتاح: المطابقة" and the function answers `{ stopped: true }`; match-nightly run again answers `{ paused: 'crm.matching' }`; المطابقة back on in the widget, with no reload.
- `health-seat-no-flip`: the Admin's `/s/health` answers `canFlip: true`; the salesperson (`agent`) gets every card with `canFlip: false`, and their flip of المطابقة is refused with 'المفاتيح دي لصاحب الحساب بس', leaving the switch and its version as they were. Needs the seeded seats (`ALAMEEN_TEST_LOGINS=1`, set by up.sh).
- `cleanup-health`: turns المطابقة back on through GraphQL if a step left it off; the widget shows it on.

`--only sign-in,health-card,switch-stops-run,health-seat-no-flip,cleanup-health`.
