# B9 architect brief (2026-12-09)

Goal: build B9 (da5ater/alameen#45, "Listing media, posts and Vivia card") in the `alameen` Twenty app so each Listing is the one complete record Vivia (our WhatsApp assistant, built later) answers from: its photos by shot, edited videos, posts with links, Q&A, and a readiness checklist, with private facts kept out of anything Vivia sees. The model is the resolved decision in #44 (read its body in full: `gh api repos/da5ater/alameen/issues/44 --jq .body`). Also read #42 (record vs derived, idempotency, constraints) and #43 (stack idioms: Twenty app SDK, media, sharp).

Done when (#45):
1. In Arabic, a Listing shows its photos (by shot), edited videos, posts with links, Q&A, and a readiness checklist.
2. A test proves a context built for Vivia contains no private field and no internal media.
3. Uploading the same photo twice keeps one file.

Not in scope: Vivia sending media; the nightly Page API stats pull.

## Where things are
- Worktree (read only for you): /home/mohamed/Personal/alameen-b9, branch b9-listing-media, develop @ e0bb60e2a9. App: packages/twenty-apps/alameen (v0.13.15). Twenty v2.9 fork; SDK source at packages/twenty-sdk/src/sdk; server at packages/twenty-server.
- Earlier plans that show how this app is built: ~/.claude/orchestrate/alameen/plans/B5-jobs.md, B10.md, B6.md, B6-opus.md (format to follow).
- Patterns to reuse: src/ids.ts (uid keys, snapshot test), src/objects/listing.object.ts, src/page-layouts/record-page.ts (relationCard, canvasTab), src/jobs/api.ts + logic-functions (cron functions, 200-row chunking), src/make-it-ours (post-install metadata changes), alameen/dev/seed.mjs (sample data, fixed ids a1a00000-…), alameen/dev/app.sh.
- A parallel branch (B6a, /home/mohamed/Personal/alameen-b5, branch b6a-leads, not merged) also edits listing.object.ts (inverse relations for matches) and src/today/sections.ts. Keep edits to those shared files small.

## My data shape sketch (challenge it)
- **Media** (وسائط): file (FILES), kind (PHOTO · RAW_CLIP · EDITED_VIDEO · DESIGN · DOCUMENT · VOICE_NOTE), stage (RAW · EDITED · PUBLISHED), shot (LIVING_ROOM · KITCHEN · BATH · VIEW · STREET · BUILDING · PAPERS), order, durationSeconds, orientation, thumbnail, checksum (unique), visibility (PUBLIC · INTERNAL, default INTERNAL), descriptionAr, whatsappMediaId + whatsappMediaExpiresAt; M2O property (required?), M2O listing (optional). The content-engine Short object doesn't exist yet: say how it attaches later.
- **Post** (منشور): M2O listing, channel, type, url (LINKS), externalPostId, postedAt, caption, ctaKeyword; media used (junction? defer?).
- **Post stat** (إحصائية): M2O post, capturedAt, reach, plays, watchTimeSeconds, comments, shares, dms. Append-only, derived.
- **Listing Q&A** (سؤال وجواب): M2O listing, question, answer, status (OPEN · ANSWERED), askedAt, answeredAt.
- **Media send** (إرسال): M2O media, M2O person, channel, sentAt, repliedWithin24h.
- **Listing**: derived `viviaReady` + missing items (how stored and recomputed?), O2M inverses.
- **Sayable / private**: a typed registry in code covering every Listing field (and the Property fields Vivia reads), exhaustive so a new field without a class fails typecheck or a test. A pure `buildViviaContext(...)` reads only sayable fields and PUBLIC media. Private per #44: bottom price, owner name and phone, reason for selling, commission, other offices listing it.

## Questions the plan must answer, with file:line evidence
1. **Thumbnail with sharp at upload.** Can an app logic function bundle and run a native module (sharp) under this fork's local driver (and the Lambda driver later)? How does the SDK bundle function dependencies? If it can't, what is the fallback (server-side, a separate worker, the client) and its cost? Where does the thumbnail live (second FILES field, same file record)?
2. **Same photo twice keeps one file.** How does a FILES field upload reach storage, and where can we compute the checksum and stop the duplicate: a database-event trigger after create, an HTTP route we own for uploads, or something else? What exactly happens to the second upload (record rejected, merged onto the first, file deleted) and how a user sees it. Is a unique index on checksum per workspace enough (Twenty's unique indexes ignore deletedAt, see B6-opus.md finding 3)?
3. **Readiness.** Twenty has no formula field. Stored derived fields recomputed by a database-event function or cron, or computed at read time by a front component on the record page? Rules per #44: area, price, size, rooms, floor, finishing, papers status, ≥ 5 PUBLIC photos covering living room, kitchen, bath, view, building, ≥ 1 edited video, confirmed within 30 days. Which of these live on Property vs Listing today?
4. **Record page.** How the Listing page shows photos grouped by shot, edited videos, posts with links, Q&A and the checklist, in Arabic, RTL, using what this fork supports (relation cards, filtered views, front components). Give the widget list.
5. **The Vivia privacy test.** Where the classification lives, how exhaustiveness is enforced, and the test that proves no private field and no internal media reach the context. The boundary must be in code, not a prompt.
6. **Size.** Count the lines. Over about 1,500, or if the record page needs a front component plus backend, propose the cut into ordered PRs.

## Constraints (project traps, every one applies)
- No file under packages/ outside packages/twenty-apps/alameen (Twenty stays upstream-shaped).
- Arabic labels, RTL, user names in <bdi>.
- Every record lives in a workspace; no query across workspaces.
- Twenty refuses writes over 200 rows: chunk and test over 200.
- App cron functions run in worker local time.
- Test data: names end in (عينة), phones +2010999900xx, no real people.
- Derived fields are written only by functions and labelled as computed; functions never write what a person typed.
- Idempotent: a rerun writes nothing.
- Memory: 7 GB machine, other threads run stacks. Do NOT start a dev stack, docker, a build or Playwright. Reading code, `grep`, and small `node` scripts are fine. Spawn no agents.

## Output
Write your plan to ~/.claude/orchestrate/alameen/plans/B9-<your model>.md in the B6-opus.md format: what you found that changes the brief (file:line), data shape tables (field, type, record/derived, note), the answer to each question, units that each end in a check, hard invariants the builder must meet and the reviewer must test, verify steps for a click-through handoff, line estimate, and open questions for Mohamed (product calls only). Reply with a 10-line summary.
