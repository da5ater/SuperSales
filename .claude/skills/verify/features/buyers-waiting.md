# Buyers waiting (مستنيين ده, #66)

How many buyers are looking for exactly this listing or property, and who they are, on its own page. Counted from the Matches the match jobs already made (`features/leads.md`): no matching rule of its own.

## Sub-features

- `count` a buyer waits on a listing while one of their Matches to it is open (جديدة, اتعرضت عليه or مهتم), the offer is still live (an AVAILABLE listing, a sighting seen within 30 days), its Wish is شغال and the buyer is not lost: the same offer, wish and buyer conditions the match job asks before it makes a Match. A sold listing or an old post shows nobody waiting. مش مهتم and اتشالت close it. Each buyer counts once, whichever of their wishes brought them; their chip shows their best fit (في الميزانية first) and how far it got. The rule is `src/jobs/buyers-waiting.ts`.
- `property` a property counts the buyers waiting on any of its listings or sightings, each once.
- `widget` مستنيين ده, a front component on the first tab of every Listing page (above شافه) and every Property page, fed by `POST /s/buyers-waiting { kind, recordId }` (`buyers-waiting.logic-function.ts`). Headline in Arabic count forms (مشتري واحد, مشتريين, 3 مشترين, 11 مشتري; "مفيش مشتري مستني حاجة زي دي دلوقتي" for none), then one chip per buyer, name inside `<bdi>`, with فوق الميزانية / السعر مش معروف / بعملة تانية and اتعرضت عليه / مهتم when they apply. A chip opens the buyer. A failed load says so and shows no count.

## How to get to it (user POV)

- Open any listing (العروض) or property (العقارات): on the first tab, under the cards, مستنيين ده says how many buyers want exactly this and names them. Click a name to open that buyer.

## Driving it with verify.mjs

- `buyers-waiting-listing`: a probe area of its own (so no sample offer or buyer joins in), a property there with a listing and a sighting at 1.5M, three buyers with a wish for it (one lost), match-recent run once; exactly the two live buyers are matched. The listing page's headline matches the count of waiting buyers read from the server, the two live probe buyers are listed once each (names in `<bdi>`), the lost one is not; a chip opens the buyer's page.
- `buyers-waiting-property`: the first buyer's Match to the listing turns مش مهتم: they leave the listing's list and count, and stay on the property's, which counts the listing and the sighting with each buyer once. Then the listing is marked SOLD: its page says nobody is waiting, and the property still lists both buyers through its sighting.
- `cleanup-buyers-waiting`: soft-deletes the probes, their area, wishes, every Match of the probe buyers and their events, and checks no probe Match is left (a leftover Match stays in القرارات and crowds out the decisions steps). A failed run removes them too.

`--only sign-in,buyers-waiting-listing,buyers-waiting-property,cleanup-buyers-waiting`.
