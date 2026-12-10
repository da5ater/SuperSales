# What the vault asks for that no issue covers (2026-12-07)

Two readers went through the vault (system notes, worksheets, offer variables, inbox, sales and competitor research; course transcripts skipped) against issues #1–#48. Every gap below quotes a vault note; 19 of the quotes were re-checked word for word. Trail: `~/.claude/orchestrate/alameen/vault-gaps/trail.md`.

"Chosen" = in Script v1.0, Funnel v2, Offer, an approved worksheet decision, or a variable in `testing`. "Idea" = a variable or research suggestion still at `idea`.

## Decide first (they change what gets built)

1. **Privacy of people seen in groups.** Vault: "no names of private people stored" (Facebook market radar), "no harvesting strangers' phone numbers … Egypt's data law 151/2020" (REA branch), "store only what's on the sign" (Property map). The build: B5 links every Sighting's poster to a Person, and #36 counts phones seen across posts to spot brokers. Options: store posters only when they are offices or brokers; or keep a phone hash, not a name; or keep as is.
2. **Brokers: blocked or partners?** #36/#47 block every broker. Vault: "Work in networks. Brokers share deals and split commissions" (MVO Worksheet), and the Partner-broker split variable keeps "a list of partner simsars who honour it". A partner Office needs to be exempt from the block.
3. **Is the fee in scope?** #1 lists "fee, law, broker registration" as out of scope; the vault calls collecting the fee the real problem (NOR Hypothesis), and #39 already tracks commission. Gaps marked (fee) depend on this.
4. **Stages.** #38: started → qualified → call → viewing → deal. Funnel v2 adds *book a call* and *fee agreed* between call and viewing, and the seller's "yes" is a booked **shoot date** ("the seller books a shoot date / the buyer books a viewing", Funnel). One stage list or a buyer and a seller one?
5. **Dashboards.** #47/#48 hide Twenty's dashboards, but #39 needs "a dashboard sums uncollected commission" and the vault picked "Twenty's dashboards + our widgets" (System decisions).

## Gaps by piece

### B5 follow-up (Property, Listing)
| Gap | Source | Status | Size |
|---|---|---|---|
| Sale or rent on a Listing, with rent price | "Listings stay in the catalog, but there is no push" (MVO) | chosen | S |
| "Papers checked by us": date, who, documents seen | Script part 11, competitors #17 "Fresh and checked badge" | chosen | S |
| Per-property estimate vs asking price, gap flagged; comparables in same area/type/size | Free price check for sellers (testing); "sellers inflate prices (often 2x)" | chosen | M |
| GPS pin and prospect status (sign only, unfinished) | Property map "One pin per property … the phone's GPS places the pin" | chosen | S |
| Net price to seller; signed fee-on-sale paper | 04 Variables | idea | S |

### B6 (People, wishes, stages, calls)
| Gap | Source | Status | Size |
|---|---|---|---|
| Next follow-up date and booked call time on every lead | Script "Log it and set a follow-up date"; Funnel v2 step 4 | chosen | S |
| Reminder chain before a lead goes lost, incl. "qualified, no call booked" | AI support agent | chosen | M |
| Lost reason / objection heard, counted | Script "End politely and log it"; NOR table | chosen | S |
| Call fields: branch (seller/buyer), length, recording consent, commitment 1–10, magic statement heard | 07 Calls/_Call template, Script part 8 | chosen | S |
| Money ready or must sell first (a buyer who is also a seller lead); visit-now vs videos-only | Offer "Videos only: everyone else" | chosen | S |
| Down payment the buyer can afford + years (lets auto-match use Listing installments) | Script objection 4 | chosen | S |
| First-reply time per lead (the 5-minute promise) | Reply in 5 minutes (testing) | chosen | S |
| Temperature hot / warm / researching from the 6-question filter | System backlog | chosen | S |
| WhatsApp consent + leads-only group membership | System decisions "consent log"; Organic attraction | chosen | S |
| One Person per phone (merge duplicates) | Lead history | chosen | S |
| Funnel version on every lead and deal, not only on Calls | Feedback engine | chosen | S |
| "Offered" log: which listing was proposed to which buyer, and the answer | Lead history "offers made, outcome" | chosen | M |
| "N buyers waiting for exactly this" on a Listing page | Buyers-waiting list | idea | S |
| Referred-by link and reward owed | World-class broker playbooks | idea | S |
| Nurture: owners and past clients not contacted in N days | Monthly home-value message | idea | M |

### B8 (viewings, deals, commission)
| Gap | Source | Status | Size |
|---|---|---|---|
| Fee agreed before the meeting: %, date, on which call (fee) | Funnel v2 step 6 | chosen in funnel, variable still `idea` | S |
| Viewing mode: in person or video call | Data model "abroad = video viewing" | chosen | S |
| Dad's internal share on a deal (fee) | MVO Q1 "he only took, for example, 30%" | chosen | S |
| Deposit (عربون) and commission paid in dated parts (fee) | Write the contract at the deposit | idea | M |
| Listing shared with office X at Y% before sharing (fee) | Partner-broker split | idea | S |

### B10 (Today, menu)
- Today also shows: booked calls and follow-ups due, viewings still to book, leads stuck mid-funnel, the daily quota and gap vs goal ("Gap vs goal this month", Daily loop). Chosen, M.
- Freshness call tasks go to Dad ("Vivia or Dad gets a nudge", Data model). S.
- #48 says it runs before B5; B5 already made the app, so B10 adds to it.

### New pieces
- **Reports:** funnel counts and rate per step, calls won/lost, close rate, monthly target vs actual, supply vs demand per Area (Feedback engine, Reverse engineering). M–L.
- **Variables (experiments):** each offer variable with status, keep/drop rule, and which were active on each call and deal ("we need to save it and add it in our system", NOR Q6-7). M.
- **Import real data:** the 27-number broker list, `07 Calls/`, `05 Deals/`. Waits on decision 1. M.
- **Outreach queue:** prospect, draft, sent/replied/became a chat, daily quota (decided in #18, no build issue). M.

## Text to fix in issues (no decision needed)
- #35, #36, #39 comments still say "tenant_id goes first in indexes"; #43 dropped tenant_id.
- #33's screenshot list still names Opportunities and Companies.
- Lead source values differ: #38 has ad, post, group, referral, sign, Dad; the Call template has page-dm and direct-outreach.
- Vault is stale in places: Offer.md still recommends the rejected introduction log; System decisions still puts Arabic + Tauri first.
- Commission default is unsettled inside the vault: 2.5% (Funnel v2) vs 1% each side (Reverse engineering).
