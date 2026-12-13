# Team roles (الصلاحيات)

Role-specific menus and data for the three-person team (#82), with Twenty's own roles. Steps live in `roles.mjs`.

## Sub-features

- `seats` two app roles, built from one table per object (`src/roles/access.ts`): مندوب (the agent, `role.salesperson`) works listings, properties, people, offices, wishes, matches, calls, viewings, proposals, media, notes and tasks; reads variables; gets no deals, payments, deal variables, sightings, posts, post stats, events or decision marks. شريك (Dad, `role.partner`) gets all of that plus deals, payments and deal variables, and reads events and decision marks. Mohamed stays Twenty's Admin. No seat has settings, tools, permission flags, trash or destroy.
- `fields` the agent can neither read nor write the owner's money and our fee: أقل سعر, صافي للمالك, خطة تخفيض السعر, فرق عن السوق %, ورقة العمولة on a listing; تقديرنا, اتقدر يوم, سعر السوق التقديري on a property; متوسط سعر المتر on an area; العمولة المتفق عليها % and رسوم المعاينة on a viewing; السعر اللي عايزه on a person. A field restriction holds on every listing: Twenty has no "only the listings he owns".
- `app-role` the app's own role (the one its functions run with) cannot be given to a person, an agent or an API key.
- `routes` every `/s/*` route reads the caller's own permissions (`src/roles/viewer.ts`) and answers only what that role may read: القرارات drops what the caller cannot read and blanks money from a field they may not read; decisions/act answers a hidden item as unknown and refuses an approve without update; مستنيين ده, the gallery, جديد and شافه answer nothing to a role that cannot read what they show. A caller with no user (an API key, a cron run) gets nothing.
- `accounts` `alameen/dev/accounts.json`: `agent` (agent@alameen.dev, English) with `"role": "role.salesperson"`, Dad with `"role": "role.partner"`; `seed.mjs` joins each through the invite link and assigns the role found by its universalIdentifier.

## How to get to it (user POV)

- Sign in as agent@alameen.dev: the menu has العروض, الناس, المعاينات, المكالمات and no الصفقات or الظهورات; a listing shows السعر المطلوب but no أقل سعر; Settings' data model and roles are not reachable.
- Sign in as Dad: الصفقات is in the menu, a deal opens with its money, a listing shows أقل سعر.

## Driving it with verify.mjs

- `roles-agent-menu`: the agent signed in (password field gone, اليوم in the menu), after a reload: العروض, الناس, المعاينات, المكالمات shown; الصفقات and الظهورات not.
- `roles-agent-no-bottom-price`: the sample flat listing's page and the listings table, each after a reload, show no أقل سعر.
- `roles-agent-api`: with the agent's token, a select, a filter and a sort on bottomPrice, netPriceToSeller, listing.deals, deals, payments, sightings and events are refused or empty; each query works for the verify login (an Admin), so the refusal is the role's.
- `roles-agent-routes`: a probe seller (priceWanted 2,000,000, follow-up due) and a match on a probe sighting. The verify login's queue holds both, the follow-up at 2,000,000; the agent's holds the follow-up with no money and not the match, and nothing the Admin's does not; decisions/act approving the match as the agent answers ok:false and the match stays NEW; مستنيين ده answers the agent on a listing.
- `roles-agent-no-settings`: /settings/objects and /settings/roles send the agent elsewhere.
- `roles-partner-deals`: Dad signed in: الصفقات in the menu; the sample land deal opens with اتباع بكام and its soldPrice reads 3,000,000 through his token; the sample listing shows أقل سعر.
- `cleanup-roles`: soft-deletes the probes and their events, closes the two browser contexts. A failed run removes them too.

`--only sign-in,roles-agent-menu,roles-agent-no-bottom-price,roles-agent-api,roles-agent-routes,roles-agent-no-settings,roles-partner-deals,cleanup-roles`.
