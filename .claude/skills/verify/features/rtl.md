# Arabic, right to left

Al-Amin is Arabic. The app opens in Arabic (`ar-SA`) for anyone who has not picked a language: the sign-in page included, whatever the browser's language (`packages/twenty-front/src/utils/i18n/alameenDefaultLocale.ts`). After sign-in the workspace member's own locale wins; English stays in Settings > Experience. `<html>` carries `lang` and `dir` (`rtl` for Arabic), written only by `dynamicActivate`.

Accounts (`alameen/dev/accounts.json`): Mohamed and Dad are `ar-SA`; `verify@alameen.dev` (حساب الاختبار, Admin) is `en` and is the login every verify step uses, so the English selectors hold and no run changes Mohamed's or Dad's language. `seed.mjs` moves Mohamed and Dad to Arabic once per workspace (marker `alameen/dev/.run/arabic-default-<workspaceId>`), never again.

Layout: a PostCSS plugin (`packages/twenty-front/alameen/logicalDirectionPostcssPlugin.ts`) rewrites physical left/right in our own CSS to logical properties at build time, so Twenty's source keeps its upstream shape. Direction icons (chevrons, arrows) flip in `src/alameen-rtl.css`. User-entered names render inside `<bdi>` (`OverflowingTextWithTooltip`), phone numbers stay left to right.

Proof:

- `arabic-rtl` step (`rtl.mjs`): a fresh English-language browser gets `<html dir="rtl" lang="ar-SA">` on `/welcome`; Mohamed signs in through the Arabic page and `<html>` then follows his member locale (`rtl` for Arabic), whichever language he picked; المكاتب shows `Delta Homes (عينة)` inside `<bdi>`; his member locale is the same before and after; the English verify session stays `ltr`/`en`. Then الفلوس, a grid page: every widget lies inside the page (Twenty's grid placed widgets past column 0 off the page right to left; `alameen-rtl.css` keeps the grid itself left to right).
- Screenshots: `node .claude/skills/verify/rtl-shots.mjs --label before|after --as owner|verify` writes the nine main pages to `alameen/dev/.run/rtl-shots/<label>-<as>/`.
