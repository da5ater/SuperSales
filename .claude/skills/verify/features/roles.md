# Team roles (الصلاحيات)

Role-specific menus and data for the three-person team (#82), with Twenty's own roles. Steps live in `roles.mjs`.

## Sub-features

- `seats` two app roles, built from one table per object (`src/roles/access.ts`): مندوب (the agent, `role.salesperson`) works listings, properties, people, offices, wishes, matches, calls, viewings, proposals, media, notes and tasks; reads variables; reads the decision marks; gets no deals, payments, deal variables, sightings, posts, post stats or events. شريك (Dad, `role.partner`) gets all of that plus deals, payments and deal variables, edits the decision marks and reads events. Mohamed stays Twenty's Admin. No seat has settings, tools, permission flags, trash or destroy.
- `fields` the agent can neither read nor write the owner's money and our fee: أقل سعر, صافي للمالك, خطة تخفيض السعر, فرق عن السوق %, ورقة العمولة on a listing; تقديرنا, اتقدر يوم, سعر السوق التقديري on a property; متوسط سعر المتر on an area; السعر اللي عايزه on a person. A field restriction holds on every listing: Twenty has no "only the listings he owns".
- `app-role` the app's own role (the one its functions run with) cannot be given to a person, an agent or an API key.
- `routes` every `/s/*` route runs with the caller's own role (Twenty applies it to the route's reads and writes), so each first reads the caller's permissions (`src/roles/viewer.ts`) and leaves out what that role cannot read instead of failing: القرارات drops each type whose objects or money fields the caller cannot read (a seller follow-up carries السعر اللي عايزه, so the agent gets none) and each item on an object they cannot read; decisions/act answers a hidden item as unknown, refuses an approve without update, and refuses a skip or snooze unless the caller may edit the marks (one mark hides an item for everyone); مستنيين ده, the gallery, جديد and شافه answer nothing to a role that cannot read what they show. A caller with no user (an API key, a cron run) gets nothing. Code a route bundles takes standard object ids from `src/make-it-ours/state.ts`, never from twenty-sdk/define, which the build stubs (`runtime-imports.spec.ts`).
- `accounts` `alameen/dev/accounts.json`: `agent` (agent@alameen.dev, English) with `"role": "role.salesperson"`, Dad with `"role": "role.partner"`; `seed.mjs` joins each through the invite link and assigns the role found by its universalIdentifier, on a dev stack only (`ALAMEEN_TEST_LOGINS=1`, set by up.sh): the desktop app and the server deploy run the same script on the family's real workspace, where the agent test login never joins and Mohamed gives the roles in Settings > Members.

## How to get to it (user POV)

- Sign in as agent@alameen.dev: the menu has العروض, الناس, المعاينات, المكالمات and no الصفقات or الظهورات; a listing shows السعر المطلوب but no أقل سعر; Settings' data model and roles are not reachable.
- Sign in as Dad: الصفقات is in the menu, a deal opens with its money, a listing shows أقل سعر.

## Driving it with verify.mjs

- `roles-agent-menu`: the agent signed in (password field gone, اليوم in the menu), after a reload: العروض, الناس, المعاينات, المكالمات shown; الصفقات and الظهورات not.
- `roles-agent-no-bottom-price`: a probe bottom price (7,654,321) is set on the sample flat listing; its page after a reload never shows that value (Twenty draws a restricted field as an empty locked row), and the listings table shows no أقل سعر column; the cleanup puts the old value back.
- `roles-agent-api`: with the agent's token, a select and a sort on bottomPrice, netPriceToSeller, listing.deals, deals, payments, sightings and events are refused or empty; each query works for the verify login (an Admin), so the refusal is the role's. A filter on bottomPrice (top level and inside or/not) and a filter on the history's text are refused with an error (#187; the text filter is refused for the Admin too), the agent's update and delete of a history row are refused, a filter through `match.sighting` (top level and inside not) and counts over the history text are refused (#214), and the record history (timelineActivities, read directly and under the listing) carries no bottomPrice key for the agent while the Admin sees the probe change, also when the read leaves out `name` (#214).
- `roles-agent-routes`: a probe seller (priceWanted 2,000,000, follow-up due) and a match on a probe sighting. The verify login's queue holds both, the follow-up at 2,000,000; the agent's holds neither, holds the stale sample listing's owner call, and nothing the Admin's does not; his skip of that call answers ok:false and the call stays in the Admin's queue; decisions/act approving the match as the agent answers ok:false and the match stays NEW; مستنيين ده answers the agent on a listing.
- `roles-agent-no-settings`: /settings/objects and /settings/roles, after a reload, either send the agent elsewhere or show the settings menu without what they list for an Admin (العروض, شريك).
- `roles-partner-deals`: Dad signed in: الصفقات in the menu; the sample land deal opens with اتباع بكام and its soldPrice reads 3,000,000 through his token; the sample listing shows أقل سعر and his token reads the probe bottom price.
- `cleanup-roles`: soft-deletes the probes and their events, closes the two browser contexts. A failed run removes them too.

`--only sign-in,roles-agent-menu,roles-agent-no-bottom-price,roles-agent-api,roles-agent-routes,roles-agent-no-settings,roles-partner-deals,cleanup-roles`.
