# Compare cuts of the Downtown reel

Run `node .claude/skills/verify/verify.mjs --only sign-in,cut-results` on a disposable development stack with the original Downtown and house samples, FFmpeg, an empty media approval key and an empty release test sink.

The `cut-results` step approves two exports on one campaign. The local Postiz double confirms both Page releases. The fixture moves those receipts into a completed 30-day window and signs simulated enquiries and replies with the temporary approval key. It creates dated qualification events, viewings, deals and a commission payment in the development workspace. All audience measures are synthetic. No post or message leaves the stack.

Check A against B after reloading the campaign. A has 50,000 views, eight qualified buyers, one held viewing and no closed deals. B has 8,000 views, 19 qualified buyers, six held viewings and one closed deal with EGP 4,000 collected. The owner enters the figures with the keyboard. The owner and the second reviewer reload the results after a duplicate qualification, unrelated viewings on both listings, a no-show and an open deal. The verifier checks all six viewing IDs and opens a viewing and the closed deal in separate tabs. Removing B's audience source must leave A intact and B's views unknown.

The step clears the test settings, removes the campaign, media and generated CRM rows, and checks that the records are gone. Use a fresh disposable workspace after an interrupted run.
