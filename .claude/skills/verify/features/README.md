# Feature map

Maintained source of what to verify. One file per user-facing feature; each says how a user reaches it and what end state proves it.

- [people.md](people.md) - sign in, People table, create, open and delete a person. Driven by `verify.mjs` today.
- [stack.md](stack.md) - the local stack itself: up, down, data survives a restart.

Add a file here when a piece adds a feature (listings, leads, Arabic RTL), and add matching steps to `STEPS` in `verify.mjs`.
