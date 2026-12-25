# Review a family offer on Today

Run `node .claude/skills/verify/verify.mjs --only sign-in,family-intake` with the local stack and `espeak-ng` with its Arabic voice installed.

The `family-intake` step simulates a Chatwoot WhatsApp conversation at the inbox event boundary. It uses a synthetic voice note with a supplied transcript and six locally generated room images. The only outbound transport is the test log. No phone or live provider is required.

1. In **اليوم**, open the offer under **القرارات**. Two flats match. Authorize the clarification asking which flat Dad meant. All files remain private and unattached.
2. Dad identifies the flat. Check the recording, six thumbnails, 120 m², and EGP 1,500,000. A photo arrived twice. Only the floor is missing.
3. Check Dad and the listing in the preview. Authorize the floor question. The test log preserves the clarification and one floor request.
4. Dad answers twice with the same message. Correct the area to 121 m² and confirm the offer on floor 3.
5. Compare the broker's floor 5 with Dad's reply. Defer the conflict, then reject it. The floor stays at 3. Accept a later correction to floor 7.
6. Reopen the listing. The step checks the saved records, private attachments, source evidence, task count, role assignments, and empty publication and media send logs.

The verifier prints the test request and resulting records before cleanup. Screenshots use the `family-` prefix.
