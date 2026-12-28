# Verify private cuts on a shared shoot

Run `node .claude/skills/verify/verify.mjs --only sign-in,media-revisions` in a disposable development workspace. Leave `MEDIA_APPROVAL_KEY` empty. The step uses FFmpeg and ffprobe. It generates private clips with a tone and two photos.

To repeat the subtitle trial, set `VERIFY_MEDIA_FIXTURES` to a private directory containing **only disposable data**. Supply a four-second `raw.mp4` and a three-second vertical `external.mp4` with the same correction. The verifier saves the app's corrected export as `inline-<campaign-id>.mp4` there.

1. Open the campaign on **بيع شقة وسط البلد (عينة)** in two signed-in Arabic sessions. Order the original shots and photos. Use the player to choose a frame if the browser supports H.264. Check the time fields and right-to-left subtitle.
2. Render a vertical cut. Reject a raw file as the export. Confirm approval fails before the verifier sets a disposable key.
3. Approve the first cut. Match the preview bytes to its digest and inspect the audio, duration, and frame size. Check that anonymous requests and restricted seats cannot open the preview. Try the preview credential on the raw file and expect rejection.
4. Cancel a change with Escape. Change **شقة وسط البلدة** to **شقة وسط البلد** and move the cover from 1 to 2.5 seconds. The old approval must stop working. Approve the new render and reload the second session to check the history and the preview.
5. Link the external export to a new cut. Repeat the import and check that the counts stay the same. Restore the first cut, approve it again, and compare the bytes. Replace the export file on the same row and confirm preview closes.

The verifier closes both sessions, clears its key, removes the trial campaign and its media, and checks for remaining rows. The generated clips exercise the controls. Listening for a transcription error needs a spoken fixture.
