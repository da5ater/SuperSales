# Pulse and جديد (النبض)

The rest of the اليوم page (#85, slice 3): a **جديد** strip at the top, القرارات under it, then **النبض**, the event feed. Steps live in `pulse.mjs`; `today.mjs` holds the page helpers.

## Sub-features

- `pulse` النبض is a RECORD_TABLE widget over the `pulse` view (`views/pulse.view.ts`, TABLE_WIDGET of opsEvent): the line, when, person, listing, property, newest first. Twenty's own record table, so it is live through Twenty's event stream. Each line's person, listing or property chip links to the record; the line itself opens the event.
- `audience` a module declares `pulse: 'shown' | 'private'` in its contract. The view's filter is made from the shown modules' ids (an OR group of `module contains <id>`), so a private module's events, and those of a module added later that has not said `shown`, never show. manifest.spec checks every module declares it, the filter lists exactly the shown ones and no id contains another (Twenty's text filter is a contains).
- `strip` جديد is one front component (`new-listings.front-component.tsx`) fed by `POST /s/new-listings`. A listing is new when its createdAt or listedAt is within the last 48 h (exactly 48 h still counts; wall-clock hours; a listed date in the future counts for nothing), newest first by the later of the two, without WITHDRAWN or SOLD, without the ones this user has a `listingSeen` row for, at most 30. The pure rules are `src/pulse/new-listings.ts`.
- `card` cover photo (the first PUBLIC photo media with a thumbnail, lowest sortOrder; a grey "من غير صورة" box if none), name and area in `<bdi>`, asking price (1,200,000 ج), deal type (بيع / إيجار), who sourced it (`sourcedBy`'s name, else createdBy's name) and the channel from createdBy.source: MANUAL يدوي, API API, IMPORT استيراد, APPLICATION تطبيق, WORKFLOW سير عمل; any other source shows no channel.
- `live` the strip listens to Twenty's event stream for `listing` (a `graphql-sse` style subscription on /metadata with the component's app token, then `addQueryToEventStream`, `src/pulse/live.ts`) and reloads on each event (250 ms debounce, also on every reconnect). No polling.
- `seen` clicking a card posts `POST /s/new-listings/seen { listingId }` and opens the listing. The same route is called by شافه, a small widget on the first tab of every listing page, on mount: opening the listing any way (table, search, card) marks the user seen. One `listingSeen` row per (listing, user), id from the pair; a duplicate counts as seen and a trashed row is restored. The user is the one in the route's own access token (`userId`), never one the body names. شافه lists the names of the users who opened it.
- `sort` the Listings index view sorts by createdAt, newest first.

## How to get to it (user POV)

- Sign in, open اليوم. At the top the strip of new listings (cards, scrolling sideways; "مفيش عروض جديدة" when none), then القرارات, then النبض, a table of what happened, newest first. A change made anywhere shows in the table and a new listing in the strip within seconds, with no refresh. Opening a listing removes its card for you and not for anyone else.

## Driving it with verify.mjs

- `pulse-live`: اليوم open, a window marker set; a person made through the API ten times: each line shows in النبض within 5 s with no reload (p50 and max printed); the marker is still there; the person chip of the last line opens the person.
- `pulse-private`: an opsEvent of module `vivia` and one of `crm`, written through GraphQL; the crm one shows live, the vivia one never, also after a reload.
- `new-listing-live`: a listing made through the API ten times: each card shows in جديد within 5 s with no reload; the card reads 1,200,000 ج, بيع and API, its name inside `<bdi>`.
- `new-listing-seen`: the card is clicked; the listing opens and شافه names the verify user; one `listingSeen` row with the user's id; after a reload the card is gone for the verify user, and still there for Dad (a second signed-in browser context).
- `new-listing-window` (each probe sets createdAt and listedAt, since listedAt is stamped at creation when absent): a listing made 49 h ago does not show; made 49 h ago and listed 47 h ago does; made 47 h ago does.
- `cleanup-pulse`: soft-deletes the probes, their seen rows and events; no probe card is left. A failed run removes them too.

`--only sign-in,pulse-live,pulse-private,new-listing-live,new-listing-seen,new-listing-window,cleanup-pulse`.
