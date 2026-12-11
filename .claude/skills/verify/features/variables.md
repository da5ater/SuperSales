# Offer variables (B12, #51)

Variable (متغير) in the alameen app: one thing we change in the offer or the talk to see if it sells better
(a viewing fee, a script line, free photos). It has a status (فكرة, بنجربه, ثبتناه, لغيناه), the rule that
keeps it (نثبته لو), the rule that drops it (نلغيه لو), the day to decide (نراجعه بعد) and a free-text test
log (سجل التجربة). DealVariable and CallVariable are one row per variable live on a Deal or a Call, with an
optional note (ملاحظة). No job writes any of them. Steps live in `variables.mjs`.

## Sub-features

- `variable` المتغيرات in the menu after الصفقات: every variable, the one to decide soonest first. Its page:
  الرئيسية with التجربة and السجل, a الصفقات tab and a المكالمات tab, each a table of the rows with
  Count all in the footer.
- `deal` and `call` an المتغيرات tab on the Deal and the Call page: Add New makes a row of this record; its
  note goes in the title, the variable on its المتغير card in the side panel.

## How to get to it (user POV)

- Sign in, click المتغيرات, New, type the variable, set الحالة to بنجربه, write the two rules and the day.
- Open a deal, tab المتغيرات, Add New, type a note (or nothing), pick the variable on المتغير.
- Open the variable, tab الصفقات: the deals it ran on, counted in the footer.

## Driving it with verify.mjs

- **Create.** `variables-create`: New on المتغيرات, named, الحالة بنجربه in the side panel: the API has
  TESTING; the page reads بنجربه after a reload.
- **Deal.** `variables-on-deal`: a probe deal (API), Add New on its المتغيرات tab with a note, the probe
  variable picked: the API has the row on that deal and variable; after a reload the tab lists the variable,
  Count all 1.
- **Call.** `variables-on-call`: the same on a probe call.
- **Count.** `variables-count`: a second probe deal linked through the API: the API counts 2 deals and 1 call;
  the variable page (reloaded) lists the second deal with Count all 2 under الصفقات and the call with
  Count all 1 under المكالمات.
- **Cleanup.** `cleanup-variables`: soft-deletes the probe variable, its rows, the probe deals and call, and
  their events.

`--only sign-in,variables-create,variables-on-deal,variables-on-call,variables-count,cleanup-variables`.

## What running it settled (2026-12-11, app 0.19.1)

- A TABLE_WIDGET view of a join object must list the label field first, as an index view must: with the
  relation column first Twenty drew two headers for one column and shifted every cell one column over.
- The side panel's relation picker for the new row ends `-variable-side-panel:`, not `-variable:`.
