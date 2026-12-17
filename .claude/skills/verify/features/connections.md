# الاتصالات (Connections)

#148 slice 1: one card per outside account the system works through, with its live state, and a one-time Connect for the AI model. Steps live in `connections.mjs`. Meta and the AI provider are stand-in servers on local ports; the steps refuse to run over a real `FB_PAGE_TOKEN` or `AI_API_KEY` and put every variable back at cleanup (secrets to empty).

## Sub-features

- `cards` the page الاتصالات, last in the menu: Meta (فيسبوك), بروفايل فيفيا, الذكاء الاصطناعي, each with a chip متوصل / بيخلص بعد N يوم / محتاج توصيل تاني / مش متوصل / لسه and a line of detail. `POST /s/connections` answers `{ now, canConnect, accounts }`, never a token or key.
- `meta` the Page token in `FB_PAGE_TOKEN` asks Meta's `/debug_token` about itself: never expires is متوصل, 14 days or less is بيخلص بعد N يوم, invalid, past its end or missing `pages_manage_posts` / `pages_read_engagement` is محتاج توصيل تاني with Meta's reason. When debug_token is refused, a read of the Page with the token decides.
- `ai` وصّل opens address, key and model. `POST /s/connections/ai` tries one one-token chat completion and saves `AI_BASE_URL`, `AI_API_KEY` (secret, encrypted) and `AI_MODEL` only when it answers; a refusal shows the provider's words and saves nothing. The key field leaves the page on save.
- `seat` Connect needs the APPLICATIONS permission (the Admin). A seat sees the states and 'التوصيل لصاحب الحساب بس'; its POST is refused before the provider is called.

## How to get to it (user POV)

- Sign in as the Admin, open الاتصالات from the menu. Press وصّل on الذكاء الاصطناعي, paste the address, key and model, press جرّب واحفظ: the chip turns متوصل.

## Driving it with verify.mjs

- `connections-cards`: every variable emptied; three cards; Meta and the AI مش متوصل, Vivia لسه; the Admin's وصّل.
- `connections-meta-expiring`: a stand-in page token that ends in 5 days; `/s/connections` answers Meta expiring with daysLeft 5 and no token in it; the card reads بيخلص بعد 5 يوم.
- `connections-ai-connect`: a wrong key shows 'الخدمة رفضت المفتاح: Incorrect API key provided' and saves nothing; the right key turns the card متوصل, the key field is gone, the variables hold the address and model, and a later `/s/connections` reads connected with the saved key.
- `connections-seat`: the salesperson (`agent`) gets canConnect false with three accounts; their connect answers 'التوصيل لصاحب الحساب بس' with no call to the provider. Needs the seeded seats (`ALAMEEN_TEST_LOGINS=1`, set by up.sh).
- `cleanup-connections`: the six variables back (secrets empty), the stand-in closed.

`--only sign-in,connections-cards,connections-meta-expiring,connections-ai-connect,connections-seat,cleanup-connections`.
