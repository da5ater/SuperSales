// What `verify.mjs --changed` runs: each changed path's first matching row gives the step groups it can affect.
// Groups are `people` and the modules groups.mjs finds (one per features/*.md). `'*'` means the full pass, for code every
// group stands on. Unmapped or shared files require review before the verifier starts.
//
// How the rows were made: each feature's step file says which objects it writes and reads, which jobs it runs,
// which pages and views it opens and which decisions it waits for on اليوم; a row names the app files those
// reach. A shared library is the union of the groups of everything that imports it, and scope.test.mjs checks
// that for every import, so adding an import across features fails there until the row is widened.
// Which feature a row serves, in short: L listings, O make-it-ours, LD leads, OF offered, EV events, DC decisions,
// BR brokers, LL lead-lifecycle, DL deals, FE fee, VR variables, VW views, RP reports, LM listing-media, PS posts, PU pulse,
// SG stage-gaps, BW buyers-waiting, NU nurture, RF referrals, BM buyer-money, WA whatsapp, GP group-posts, SP splits, RN running, HL health.
import { readFileSync } from 'node:fs';
import { MODULES } from './groups.mjs';

const L = 'listings';
const O = 'make-it-ours';
const LD = 'leads';
const OF = 'offered';
const EV = 'events';
const DC = 'decisions';
const BR = 'brokers';
const LL = 'lead-lifecycle';
const DL = 'deals';
const FE = 'fee';
const VR = 'variables';
const VW = 'views';
const RP = 'reports';
const RTL = 'rtl';
const LM = 'listing-media';
const PS = 'posts';
const PU = 'pulse';
const BW = 'buyers-waiting';
const NU = 'nurture';
const RF = 'referrals';
const BM = 'buyer-money';
const WA = 'whatsapp';
const GP = 'group-posts';
const SP = 'splits';
const RN = 'running';
const HL = 'health';
const OC = 'owner-called';
const SG = 'stage-gaps';
const ALL = '*';
const monthlyFollowUp = ['contact-permission', NU, O, LD, OF, BM, DC, PS, PU, RN, HL, 'connections', 'buyer-priority'];

const APP = 'packages/twenty-apps/alameen';
const SRC = `${APP}/src`;
const VERIFY = '.claude/skills/verify';

// Groups per Twenty object of the app: who creates, reads or opens it.
const BY_OBJECT = {
  area: [L, LD, DL, VW],
  property: [SG, L, LD, BR, DL, RP, LM, PS, VW, DC, BW, GP, 'realtor-line'],
  sighting: [L, LD, BR, DL, VW, BW],
  listing: [L, O, LD, OF, EV, DC, BR, DL, VW, LM, PS, PU, NU, BW, SG],
  wish: [LD, OF, EV, BW, SG],
  'wish-area': [LD, OF, EV, BW],
  match: [LD, OF, EV, DC, VW, BW],
  'ops-event': [EV, LL, PU],
  'decision-mark': [DC, PS],
  call: [O, DC, BR, LL, VR, RP, NU, FE],
  viewing: [DL, RP, FE],
  deal: [DL, VR, RP, NU, RF],
  'deal-payment': [DL, RP],
  'listing-seen': [PU],
  media: [LM, PS],
  'media-send': [LM, PS],
  post: [PS],
  'page-comment': [PS, 'connections', 'roles'],
  'facebook-consent': ['connections', 'roles'],
  'job-run': [RN, HL],
  'ops-switch': [HL],
  'post-stat': [PS],
  'listing-question': [LM, NU],
  proposal: [OF],
  variable: [VR],
  'deal-variable': [VR],
  'call-variable': [VR],
};
const objectRows = Object.entries(BY_OBJECT).flatMap(([name, groups]) => [
  { glob: `${SRC}/objects/${name}.object.ts`, groups, why: `the ${name} object` },
  { glob: `${SRC}/indexes/${name}-*.index.ts`, groups, why: `an index on ${name}`, optional: true },
  { glob: `${SRC}/page-layouts/${name}-record-page.page-layout.ts`, groups, why: `the ${name} record page`, optional: true },
]);

const row = (glob, groups, why) => ({
  glob,
  groups: glob.startsWith(SRC) && groups.includes(DC) && groups.includes(OF)
    ? [...new Set([...groups, 'contact-permission', 'family-intake'])]
    : groups,
  why,
});

// Follow local verifier imports too. A shared helper can acquire consumers without changing its own file.
// Only narrow helpers explicitly declared by a module. An unknown file still needs review.
const consumers = new Map();
const visit = (file, name) => {
  if (!consumers.has(file)) consumers.set(file, new Set());
  const names = consumers.get(file);
  if (names.has(name)) return;
  names.add(name);
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  for (const [, dependency] of source.matchAll(/(?:from\s*|import\s*\(?\s*)['"]\.\/([\w-]+\.mjs)['"]/g)) {
    visit(dependency, name);
  }
};
for (const { name, file } of MODULES) visit(file, name);
const helperRows = [...consumers].map(([file, names]) => {
  const glob = `${VERIFY}/${file}`;
  const declared = MODULES.some((m) => m.scope?.some((item) => item.glob === glob));
  return { ...row(glob, [...names], 'verifier modules importing this file'), adds: !declared };
});

export const RULES = [
  row(`${SRC}/marketing/{release-calendar.tsx,release-week.ts,release-contract.ts,inbox-panel.tsx,inbox-contract.ts}`, [O, LD, OF, DC, PS, PU, 'connections', 'family-intake', 'media-revisions'], 'release previews in Today and on campaign cards'),
  row(`${SRC}/fields/viewing-{slot-key,partner-operator-id,tour-revision}.field.ts`, [OF, BM, DC, DL, RP, FE], 'joint tour assignment and slot protection'),
  row(`${SRC}/fields/call-{callback-due-at,manual-takeover}.field.ts`, [LL, OF, BM, DC, LD], 'callback deadline on the call and customer'),
  row(`${SRC}/front-components/{property-widget-labels.tsx,report-language.ts,use-office-language.ts}`, [ALL], 'localized copy shared across office screens'),
  row(`${SRC}/front-components/job-language.ts`, ['connections', O, LD, OF, DC, PS, PU, HL, RN], 'job status on Today and Health'),
  row(`${SRC}/scripts/exposure.ts`, ['commission', NU, RN, HL, 'realtor-line', RP, O, LD, OF, BM, DC, PS, PU, 'connections', 'buyer-priority', 'contact-permission', 'family-intake'], 'buyer evidence feeds rates and monthly activity'),
  row(`${SRC}/{front-components/partner-board.tsx,jobs/partner-balance.ts}`, [RF], 'partner balances render alongside referral rewards'),
  row(`${SRC}/{front-components/referral-rewards.tsx,jobs/referral.ts}`, ['partner-balance'], 'referral rewards render alongside partner balances'),
  row(`${SRC}/scripts/{draft,approved,comparison}.ts`, [RP, O, LD, OF, BM, DC, PS, PU, 'connections', 'buyer-priority'], 'script versions shared by approval, calls and reporting'),
  row(`${SRC}/scripts/call-evidence.ts`, [O, LD, OF, BM, DC, PS, PU, 'connections', 'buyer-priority'], 'script choices in the call panel'),
  row(`${SRC}/front-components/{script-panel,viewing-study}.tsx`, [RP], 'script controls on the funnel'),
  row(`${SRC}/front-components/call-panel.tsx`, [O, LD, OF, BM, DC, PS, PU, 'connections'], 'call controls shared by the board and customer'),
  row(`${SRC}/decisions/call-{actions,session}.ts`, [O, LD, OF, BM, DC, PS, PU, 'connections'], 'manual calls and joint viewing reservations'),
  // Not part of any run: docs, unit tests, lint and test config, CI, other skills.
  row('**/*.md', [], 'docs'),
  row('**/__tests__/**', [], 'unit tests, no stack'),
  row(`${VERIFY}/*.test.mjs`, [], 'unit tests, no stack'),
  row(`${APP}/{.oxlintrc.json,vitest.config.ts,tsconfig.spec.json,.gitignore}`, [], 'lint and test config'),
  row('.github/**', [], 'CI config'),
  row('packages/alameen-desktop/{src-tauri,scripts,ui,sidecar}/**', [], 'the desktop shell: cargo test and its own scripts/verify.mjs'),
  row('**/.gitignore', [], 'ignore list'),

  // The verify skill. verify.mjs and api.mjs sit under every step.
  // A new feature's step module registers itself (groups.mjs); older branches that still register in verify.mjs
  // change no other group by that alone.
  { ...row(`${VERIFY}/verify.mjs`, [ALL], 'runs every step'), registersOnly: true },
  row(`${VERIFY}/groups.mjs`, [ALL], 'finds every step module'),
  row(`${VERIFY}/api.mjs`, [ALL], 'every step file imports it'),
  row(`${VERIFY}/scope.mjs`, [], 'picks steps; scope.test.mjs covers it'),
  row(`${VERIFY}/scope-map.mjs`, [], 'picks steps; scope.test.mjs covers it'),
  row(`${VERIFY}/{loads,events-load,deals-load,jobs-at-scale,rtl-shots}.mjs`, [], 'measuring scripts outside the pass'),
  row(`${VERIFY}/trial-provider.mjs`, ['connections'], 'loopback Page and profile trial'),
  row(`${VERIFY}/today.mjs`, ['connections', O, LD, OF, DC, PS, PU, FE, GP, RN, VW, HL, 'trust'], 'the queue helpers those step files import'),
  row(`${VERIFY}/tabs.mjs`, [L, OF, VW, BM, SP, SG], 'the record-tab helpers those step files import'),
  row(`${VERIFY}/listing-media.mjs`, [LM, PS, 'trust', 'record-tabs'], 'its steps and the posts, trust and record tab checks that import it'),
  // Each step module registered in groups.mjs runs its own group.
  row(`${VERIFY}/new-record.mjs`, ['people'], 'the inline people steps and imported consumers'),
  row(`${VERIFY}/report-inventory.mjs`, [RP], 'inventory comparison in the monthly report'),
  ...helperRows,
  ...MODULES.map((m) => row(`${VERIFY}/${m.file}`, [m.name], 'its own steps')),
  row(`${VERIFY}/**`, [ALL], 'a verify file this map does not know: treat it as shared'),
  row('.claude/**', [], 'agent config and other skills'),

  // The alameen app, shared by every feature: ids, helpers every file imports, install config, permissions.
  // Every app change bumps the version (app.sh refuses a changed app at the same one); the bump alone is no change.
  { ...row(`${APP}/package.json`, [ALL], 'app dependencies and scripts'), ignoreKeys: ['version'] },
  row(`${APP}/{yarn.lock,.nvmrc,.yarnrc.yml,tsconfig.json}`, [ALL], 'dependencies, node version, compiler config'),
  row(`${SRC}/fields.ts`, [ALL], 'field helpers every object imports'),
  // A new feature appends ids, an app variable, a module or an event; nothing existing is rewritten, and the files
  // that use the addition map on their own rows. Any removed line makes these shared again.
  { ...row(`${SRC}/ids.ts`, [ALL], 'ids every object imports'), additiveOnly: true },
  { ...row(`${SRC}/application.config.ts`, [ALL], 'app variables read by several jobs'), additiveOnly: true },
  row(`${SRC}/roles/**`, [ALL], 'permissions of every function'),
  row(`${SRC}/make-it-ours/**`, [ALL], "relabels Twenty's own objects and menu, which every step reads"),
  row(`${SRC}/logic-functions/make-it-ours.post-install.ts`, [ALL], 'runs make-it-ours'),
  row(`${SRC}/indexes/index-on.ts`, [ALL], 'every index imports it'),
  row(`${SRC}/views/{columns,fields,on-current-record}.ts`, [ALL], 'every view imports it'),
  row(`${SRC}/page-layouts/record-page.ts`, [ALL], 'every record page imports it'),
  row(`${SRC}/jobs/api.ts`, [ALL], 'every job imports it'),
  row(`${SRC}/command-center/{contract,emit}.ts`, [ALL], 'events and the queue read these for every module'),
  { ...row(`${SRC}/command-center/registry.ts`, [ALL], 'lists the modules events and the queue read'), additiveOnly: true },

  // Jobs and the logic functions that run them.
  row(`${SRC}/jobs/freshness.ts`, [RP, 'commission', BM, 'buyer-priority', 'connections', L, O, LD, OF, DC, LL, EV, PU, DL, VW, LM, PS, SG], 'listing freshness, and the call decision that reads it'),
  row(`${SRC}/logic-functions/listing-freshness.logic-function.ts`, [L, O, DC, LL, LD, OF], 'listing freshness'),
  row(`${SRC}/jobs/market.ts`, [RP, 'commission', L, O, LD, OF, EV, PU, DC, DL, VW, LL, BM, BW, GP, PS, 'connections'], 'area medians, read by matching, the match decision and the market note'),
  row(`${SRC}/logic-functions/area-price-rollup.logic-function.ts`, [L, DL, VW], 'the area price roll-up'),
  row(`${SRC}/front-components/{office-activity.ts,office-evidence.front-component.tsx}`, [BR], 'office post evidence and authors'),
  row(`${SRC}/logic-functions/office-evidence.logic-function.ts`, [BR], 'office evidence and recount'),
  row(`${SRC}/jobs/office-evidence.ts`, [BR, DC, GP], 'office count and contributing sources'),
  row(`${SRC}/jobs/{broker,broker-run,office,office-run}.ts`, [BR, DC, GP], 'broker and office jobs; group-sort makes a broker post\'s office through office.ts'),
  row(`${SRC}/logic-functions/{broker-nightly,broker-recent,office-nightly}.logic-function.ts`, [BR, DC], 'broker and office jobs'),
  row(`${SRC}/jobs/{deal-money,commission,partner-terms}.ts`, [DL, VR, RP, NU, RF, 'commission', 'splits', 'call-fields', O, LD, OF, BM, DC, PS, PU, 'connections', 'buyer-priority', 'contact-permission', 'family-intake'], 'deal money, collection options and receipt evidence used in script comparisons'),
  row(`${SRC}/logic-functions/deal-money.logic-function.ts`, [DL, RP], 'deal money'),
  row(`${SRC}/jobs/lead-lifecycle.ts`, [L, LL, DC, EV, PU, O, LD, OF, NU], 'the reminder chain, its decisions and event lines'),
  row(`${SRC}/jobs/{nurture,nurture-run,contact-permission}.ts`, monthlyFollowUp, 'monthly follow-up dates on People and Today'),
  row(`${SRC}/decisions/nurture.ts`, monthlyFollowUp, 'monthly follow-up actions and permissions'),
  row(`${SRC}/front-components/nurture.tsx`, monthlyFollowUp, 'monthly follow-up controls on People and Today'),
  row(`${SRC}/logic-functions/nurture.logic-function.ts`, [NU], 'the nurture list'),
  row(`${SRC}/logic-functions/lead-lifecycle.logic-function.ts`, [LL, DC, EV, PU, L, O], 'the reminder chain'),
  row(`${SRC}/jobs/{match,match-run,proposals}.ts`, [RP, 'commission', L, O, LD, OF, EV, PU, DC, DL, VW, LL, BM, BW, GP, PS, 'connections'], 'matching, and the decision and event lines it feeds'),
  row(`${SRC}/jobs/buyers-waiting.ts`, [BW, OF, BM, DC, LD, O, PS, PU, 'connections'], 'who waits on a listing or property'),
  row(`${SRC}/logic-functions/match-{recent,nightly}.logic-function.ts`, [LD, OF, EV, DC, VW, BM, BW], 'matching'),
  row(`${SRC}/logic-functions/crm-viewing-{created,status}.logic-function.ts`, [EV, PU, DC, OF, DL], 'dated viewing status events'),
  row(`${SRC}/logic-functions/buyer-priority.logic-function.ts`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'daily choices and saved buyer comparisons'),
  row(`${SRC}/decisions/buyer-priority.ts`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'buyer ranking and viewing attendance'),
  row(`${SRC}/front-components/contact-permission.tsx`, [OF, BM, O, LD, DC, PS, PU, 'connections', 'buyer-priority'], 'WhatsApp permission in buyer context'),
  row(`${SRC}/decisions/contact-permission.ts`, monthlyFollowUp, 'purpose and evidence in the permission panel'),
  row(`${SRC}/front-components/buyer-priority.tsx`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'buyer priority in the customer tab'),
  row(`${SRC}/logic-functions/buyer-context.logic-function.ts`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'buyer requests, offer history and sale follow-up'),
  row(`${SRC}/logic-functions/buyers-waiting.logic-function.ts`, [BW], 'the مستنيين ده route'),
  row(`${SRC}/jobs/readiness-run.ts`, [LM, DC, PS, SG], 'the readiness checklist'),
  row(`${SRC}/logic-functions/{listing,property,media}-readiness.logic-function.ts`, [LM, DC, PS, SG], 'the readiness checklist'),
  row(`${SRC}/jobs/variable-rows.ts`, [VR], 'variable rows'),
  row(`${SRC}/logic-functions/variable-rows.logic-function.ts`, [VR], 'variable rows'),
  row(`${SRC}/logic-functions/crm-lead-stage-changed.logic-function.ts`, [EV, LD, PU, LL], 'the stage-change trigger'),
  row(`${SRC}/logic-functions/crm-{listing-created,listing-price-changed,person-created}.logic-function.ts`, [EV, PU], 'a CRM event trigger'),
  row(`${SRC}/logic-functions/crm-wish-created.logic-function.ts`, [EV, LD], 'the wish trigger'),
  row(`${SRC}/logic-functions/decisions{,-act}.logic-function.ts`, [O, LD, OF, DC, PS, PU], 'the queue on اليوم'),
  row(`${SRC}/logic-functions/{new-listings,new-listings-seen}.logic-function.ts`, [PU], 'the جديد strip'),
  row(`${SRC}/logic-functions/running{,-stop}.logic-function.ts`, [RN], 'the شغال دلوقتي routes'),
  row(`${SRC}/logic-functions/{health,switch-set}.logic-function.ts`, [HL], 'the صحة الأقسام routes'),
  row(`${SRC}/logic-functions/price-sources.logic-function.ts`, [L], "the listing’s price history"),
  row(`${SRC}/front-components/price-sources.front-component.tsx`, [L, O, LD, OF, BM, DC, PS, PU, 'connections'], "the listing’s price history"),
  row(`${SRC}/fields/finishings.ts`, [L, 'realtor-line', O, LD, OF, BM, DC, PS, PU, 'connections'], 'finishing labels in the property and price evidence'),
  row(`${SRC}/front-components/price-explanation.tsx`, [L, O, LD, OF, BM, DC, PS, PU, 'connections'], 'owner answer and reference history'),
  row(`${SRC}/jobs/price-audit.ts`, [L, DL, VW, O, LD, OF, BM, DC, PS, PU, 'connections'], 'area price evidence'),
  row(`${SRC}/pricing/**`, [L, O, LD, OF, BM, DC, PS, PU, 'connections'], "the listing’s price history"),
  row(`${SRC}/logic-functions/listing-gallery.logic-function.ts`, [LM], 'the listing gallery'),
  row(`${SRC}/logic-functions/listing-repair.logic-function.ts`, [LM, DC], 'the listing repair route'),
  row(`${SRC}/logic-functions/media-file.logic-function.ts`, [LM, PS], 'media files'),
  row(`${SRC}/logic-functions/post-{upload,publish}.logic-function.ts`, [PS], 'the post helper'),

  // Code those functions and pages import.
  // A module file declares triggers, events and decisions for the whole manifest; what it imports changes only what
  // that piece shows, so the rows below are narrower than the modules that import them.
  { ...row(`${SRC}/command-center/modules/**`, [ALL], 'declares triggers, events and decisions for the manifest'), additiveOnly: true },
  row(`${SRC}/command-center/crm/response.ts`, [DC, LL, OF, O, LD], 'recorded reply evidence for follow-ups'),
  row(`${SRC}/front-components/today-health.tsx`, ['connections', O, LD, OF, DC, PS, PU, HL, RN], 'job exceptions on Today'),
  row(`${SRC}/command-center/crm/decisions.ts`, [O, LD, OF, DC], 'the call, match, follow-up and broker decisions'),
  row(`${SRC}/command-center/crm/fee-decisions.ts`, [O, LD, OF, DC, FE], 'the booked-without-a-fee decision, imported by the CRM decisions'),
  row(`${SRC}/command-center/crm/lead-decisions.ts`, [O, LD, OF, LL, DC], 'the reminder-chain decisions'),
  row(`${SRC}/command-center/crm/viewing-decisions.ts`, [O, LD, OF, DC], 'the viewings-to-book decision, imported by the CRM decisions'),
  row(`${SRC}/command-center/crm/events.ts`, [RP, 'commission', L, O, LD, OF, EV, PU, DC, DL, VW, LL, BM, BW, GP, PS, 'connections'], 'CRM event lines, reported by matching, freshness and the stage trigger'),
  row(`${SRC}/command-center/crm/lead-events.ts`, [L, O, EV, PU, LL, DC], 'reminder-chain event lines'),
  row(`${SRC}/command-center/crm/labels.ts`, [RP, 'commission', L, O, LD, OF, EV, PU, DC, DL, VW, LL, LM, PS, NU, BM, FE, BW, GP, 'connections'], 'wording shared by CRM event lines and decisions'),
  row(`${SRC}/connections/{page-answer,trial,page-feed,facebook-grant,connections}.ts`, [O, LD, OF, DC, PS, PU, 'connections'], 'session and preview types used by Today'),
  row(`${SRC}/front-components/{page-review,trial-session}.tsx`, [O, LD, OF, DC, PS, PU, 'connections'], 'Today review and reconnect controls'),
  row(`${SRC}/command-center/posts/**`, [PS, DC], 'post decisions'),
  row(`${SRC}/trust/**`, [O, LD, OF, DC, 'trust', 'realtor-line'], 'the موثّق badge rule and run; the CRM decisions and the realtor line read it'),
  row(`${SRC}/logic-functions/listing-trust{,-property}.logic-function.ts`, ['trust'], 'the موثّق badge triggers'),
  row(`${SRC}/command-center/vivia/**`, [LM, DC], 'readiness decisions'),
  row(`${SRC}/decisions/buyer-today.ts`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'buyer-specific decision visibility on the customer tab'),
  row(`${SRC}/decisions/**`, ['connections', O, LD, OF, BM, DC, PS, PU, RN, HL], 'the queue; جديد, شغال دلوقتي and صحة الأقسام import its wording'),
  row(`${SRC}/media/**`, [LM, PS], 'media files and the gallery'),
  row(`${SRC}/posts/channels.ts`, [RP, PS, LM, DC], 'post channel labels, read by the post object and the per-post report'),
  row(`${SRC}/posts/{facebook,multipart}.ts`, [O, LD, OF, PU, PS, LM, DC, 'connections'], 'the post helper; الاتصالات reads the page settings through facebookConfig'),
  row(`${SRC}/posts/**`, [PS, LM, DC], 'the post helper'),
  row(`${SRC}/pulse/**`, ['connections', O, LD, OF, BM, DC, PS, PU, RN, HL], 'النبض and جديد; شغال دلوقتي and صحة الأقسام import the live feed and the user lookup'),
  // Every tracked job imports the tracker.
  row(`${SRC}/running/{track,now}.ts`, [ALL], 'every job imports it'),
  row(`${SRC}/running/**`, ['connections', O, LD, OF, DC, PS, PU, RN, HL, GP, 'group-replies'], 'شغال دلوقتي; صحة الأقسام reads its run rules, and so does the group replies\' pause through health/io.ts'),
  row(`${SRC}/health/**`, ['connections', O, LD, OF, DC, PS, PU, RN, HL, GP, 'group-replies'], 'صحة الأقسام, and the switch the group replies\' checkpoint pause turns off (groups/agent-run.ts)'),
  row(`${SRC}/command-center/jobs.ts`, [ALL], 'the job and switch lookup every tracked job imports'),
  row(`${SRC}/command-center/processes.ts`, [RN], 'the jobs check'),
  row(`${SRC}/vivia/answer.ts`, ['buyer-priority', BM, 'connections', LM, DC, PS, SG, O, LD, OF, PU], 'applicable questions on the listing and buyer record'),
  row(`${SRC}/vivia/{checklist,readiness,media}.ts`, ['connections', LM, DC, PS, SG, O, LD, OF, PU], 'the checklist shared by Today and listing pages'),
  row(`${SRC}/vivia/{limited-replies,context,sayable,type-questions}.ts`, ['connections', LM, DC, PS, SG, O, LD, OF, PU], 'the reviewed public facts'),
  row(`${SRC}/vivia/update-guards.ts`, ['connections', LM, DC, PS, SG, O, LD, OF, BM, PU, RN, HL], 'guards the reply claim and question approvals'),
  row(`${SRC}/vivia/question-visibility.ts`, [LM, DC, PS, SG, OF, BM, O, LD, PU, 'connections'], 'visibility shared by the listing question board and buyer context'),
  row(`${SRC}/vivia/**`, [LM, DC, PS, SG], 'what Vivia answers from'),
  row(`${SRC}/front-components/app-route.ts`, ['commission', BR, NU, BM, L, LM, PU, DC, LD, OF, O, PS, BW, RN, RP, HL, OC, 'connections'], 'every front component imports it'),
  row(`${SRC}/front-components/serialized-value.ts`, ['commission', OC, 'connections', LM, O, LD, OF, DC, PS, PU, BM, RP], "reads an input's value from the sandbox's events"),
  row(`${SRC}/fields/{property-types,type-facts}.ts`, ['commission', 'buyer-priority', SG, BM, L, LD, BR, DL, RP, LM, PS, VW, DC, BW, GP, OF, EV, 'realtor-line', OC, O, PU, 'connections'], 'property types, read by the property and wish objects, captions, group posts, the realtor line and the quick-add'),
  row(`${SRC}/{front-components/family-intake.tsx,family-intake/contract.ts}`, [O, LD, OF, DC, PS, PU, 'connections'], 'the private offer inside the decisions widget'),
  row(`${SRC}/front-components/decisions.front-component.tsx`, [O, LD, OF, DC, PS, PU], 'the queue on اليوم'),
  row(`${SRC}/front-components/listing-gallery.front-component.tsx`, [LM], 'the listing gallery'),
  row(`${SRC}/front-components/{listing-repair,listing-questions,type-questions}.tsx`, ['connections', LM, O, LD, OF, DC, PS, PU], 'the shared listing checklist'),
  row(`${SRC}/front-components/{new-listings,seen-by}.front-component.tsx`, [PU], 'the جديد strip'),
  row(`${SRC}/front-components/running-now.front-component.tsx`, [RN], 'شغال دلوقتي'),
  row(`${SRC}/front-components/health.front-component.tsx`, [HL], 'صحة الأقسام'),
  row(`${SRC}/front-components/buyer-context.front-component.tsx`, [OF, BM, O, LD, DC, PS, PU, 'connections'], 'buyer comparisons and linked seller on العميل'),
  row(`${SRC}/front-components/buyers-waiting.tsx`, [BW], 'مستنيين ده'),
  row(`${SRC}/front-components/{listing,property}-buyers-waiting.front-component.tsx`, [BW], 'مستنيين ده'),

  // Objects, with their indexes and record pages.
  ...objectRows,

  // Fields.
  row(`${SRC}/fields/person-{broker-likelihood,broker-status,groups-seen,posts-seen,properties-seen}.field.ts`, [BR, DC, NU], 'broker fields'),
  row(`${SRC}/fields/posted-sightings-on-person.field.ts`, [BR, L], 'sightings a person posted'),
  row(`${SRC}/fields/office-*.field.ts`, [BR, O, RTL], 'office fields'),
  row(`${SRC}/fields/partner-deals-on-company.field.ts`, [DL, BR], 'deals of a partner office'),
  row(`${SRC}/fields/person-{buyer-stage,seller-stage}.field.ts`, [RP, 'commission', L, O, LD, OF, EV, PU, DC, DL, VW, LL, LM, PS, NU, BM, FE, BW, GP, SG, 'connections'], 'stage lists, whose labels the event lines and decisions read'),
  row(`${SRC}/fields/person-stages.ts`, ['commission', RN, HL, 'realtor-line', RP, L, O, LD, OF, EV, PU, DC, DL, VW, LL, LM, PS, NU, BM, FE, BW, GP, SG, 'connections'], 'stage lists, whose labels the event lines and decisions read'),
  row(`${SRC}/fields/person-{follow-up-at,temperature,residence,lead-source,source-warmth,price-wanted,money-needed-by,asks-a-lot}.field.ts`, [LD, EV, LL, DC, VW, DL, SG], 'lead fields'),
  row(`${SRC}/fields/person-{whatsapp-consent-at,whatsapp-consent-how,in-leads-group,on-broadcast-list}.field.ts`, [WA], 'WhatsApp consent and lists'),
  row(`${SRC}/fields/person-{booked-at,first-message-at,first-reply-at,reply-speed,lost-reason}.field.ts`, [LD, LL, DC, NU, SG], 'lead lifecycle fields'),
  row(`${SRC}/fields/person-{nurture-group,last-contact-at,nurture-due-at}.field.ts`, [NU], 'nurture fields'),
  row(`${SRC}/fields/person-sale-resolution-id.field.ts`, [OF, BM, OC, 'person-merge'], 'buyer context resolves the sale and person merges must not copy its marker'),
  row(`${SRC}/fields/{person-money-readiness,person-sell-first-lead,buyers-waiting-on-sale-on-person,person-viewing-mode,person-down-payment-affordable,person-installment-years-needed}.field.ts`, [BM, LD, SG], 'buyer money fields on the العميل tab'),
  row(`${SRC}/fields/call-objections.field.ts`, [LL, DC, LD], 'objections on a call'),
  row(`${SRC}/fields/task-kind.field.ts`, [L, O, DC, LL], 'what a task is for'),
  row(`${SRC}/fields/calls-on-person.field.ts`, [O, DC, BR, LL, VR, RP, NU], 'calls on a person'),
  row(`${SRC}/fields/{deals-as-buyer-on-person,deals-as-seller-on-person,deals-led-on-person,viewings-as-buyer-on-person,viewings-led-on-person}.field.ts`, [DL, RP, NU], 'deals and viewings on a person'),
  row(`${SRC}/fields/{matches-on-person,wishes-on-person}.field.ts`, [LD, OF, EV, DC, VW, BW], 'matches and wishes on a person'),
  row(`${SRC}/fields/{media-on-listing,media-on-post,media-on-property,media-sends-on-person,post-on-media,spec-issues-on-media}.field.ts`, [LM, PS], 'media fields'),
  row(`${SRC}/fields/{questions-asked-on-person,questions-on-listing,review-state-on-listing-question,answer-approval-on-listing-question}.field.ts`, [LM], 'listing questions'),
  row(`${SRC}/fields/vivia-{checked-at,limited-replies,missing,progress,ready}-on-listing.field.ts`, [LM, DC, PS, SG], 'the readiness checklist'),
  row(`${SRC}/fields/{posts-on-listing,post-publish-error,post-publish-started-at,post-status,post-upload-on-listing}.field.ts`, [PS], 'post fields'),
  row(`${SRC}/fields/proposals-on-*.field.ts`, [OF], 'proposals'),
  row(`${SRC}/fields/{owned-listings-on-person,sourced-listings-on-person}.field.ts`, [L, BR, VW, NU], 'listings tied to a person'),
  row(`${SRC}/fields/seen-by-on-listing.field.ts`, [PU], 'who has seen a listing'),
  row(`${SRC}/fields/ops-events-on-person.field.ts`, [EV, PU], 'events of a person'),
  row(`${SRC}/fields/variables-on-{call,deal}.field.ts`, [VR], 'variables on a deal or call'),
  row(`${SRC}/fields/fee-viewings-on-call.field.ts`, [FE, DL, RP], 'viewings whose fee was agreed on a call'),
  row(`${SRC}/fields/{person-referred-by,person-referrals,referred-deals-on-person,referrer-on-deal,referral-reward-on-deal,referral-reward-status-on-deal,referral-reward-paid-at-on-deal}.field.ts`, [RF], 'referral fields'),

  // Views, by the feature that opens them.
  row(`${SRC}/views/property-media.view.ts`, [L, VW, LM, PS], 'a property\'s media tab'),
  row(`${SRC}/views/{listings,listings-board,listings-to-reconfirm,listings-without-property,listing-fields,above-market,four-proofs,price-history,properties,property-*,sightings,sightings-without-property,areas}.view.ts`, [L, VW, SG], 'listing and property screens'),
  row(`${SRC}/views/{posts,post-stats,listing-photos,listing-videos,listing-posts,listing-post-media,listing-post-upload,listing-questions,listing-questions-table,open-questions,vivia-readiness,media,media-sends}.view.ts`, [LM, PS, SG], 'media and Vivia screens'),
  row(`${SRC}/views/{listing-seens,pulse}.view.ts`, [PU], 'النبض'),
  row(`${SRC}/views/job-runs.view.ts`, [RN], 'every job run'),
  row(`${SRC}/views/today-*.view.ts`, [VW, SG], 'the lists on اليوم'),
  row(`${SRC}/views/ops-switches.view.ts`, [HL], 'every switch flipped'),
  row(`${SRC}/views/{leads-buyers,leads-sellers,wishes,wish-fields,wish-areas,hot-buyers}.view.ts`, [LD, VW, SG], 'lead boards and wishes'),
  row(`${SRC}/views/person-lead-fields.view.ts`, [LD, VW, BM, WA, SG], 'the العميل tab fields'),
  row(`${SRC}/views/leads-board.ts`, [LD, SG], 'the board both lead views build'),
  row(`${SRC}/views/matches.view.ts`, [LD, OF, VW], 'matches'),
  row(`${SRC}/views/proposals*.view.ts`, [OF], 'the offered log'),
  row(`${SRC}/views/ops-events.view.ts`, [EV, LL], 'الأحداث'),
  row(`${SRC}/views/decision-marks.view.ts`, [DC, PS], 'decision marks'),
  row(`${SRC}/views/{calls,call-fields}.view.ts`, [O, BR, LL, VR, RP], 'calls'),
  row(`${SRC}/views/{calls-objections,people-bookings,people-reply-speed,tasks-lead-reminders}.view.ts`, [LL], 'lead lifecycle screens'),
  row(`${SRC}/views/people-lost-reasons.view.ts`, [LL, VW], 'lost reasons, and the lost filter of مكالمات النهارده'),
  row(`${SRC}/views/people-nurture.view.ts`, [NU], 'تواصل شهري'),
  row(`${SRC}/views/people-whatsapp.view.ts`, [WA], 'واتساب'),
  row(`${SRC}/views/{people-brokers,offices,office-fields}.view.ts`, [BR, O, RTL], 'brokers and offices'),
  row(`${SRC}/views/deals-referral-owed.view.ts`, [RF], 'referral rewards owed'),
  row(`${SRC}/views/deal-fields.view.ts`, [DL, VR, RP, RF], 'the deal page fields'),
  row(`${SRC}/views/{deals,deal-*,deals-*,viewings,viewing-fields,viewings-calendar}.view.ts`, [DL, VR, RP, FE], 'deals, payments and viewings'),
  row(`${SRC}/views/viewings-without-fee.view.ts`, [FE], 'viewings booked with no fee agreed'),
  row(`${SRC}/views/{variables,variable-*,variables-*,calls-of-variable,call-variables,deals-of-variable,deal-variables}.view.ts`, [VR], 'variables'),

  // Pages, menu.
  row('packages/twenty-front/src/modules/page-layout/widgets/front-component/utils/trackDecisionReturn.ts', [DC, 'marketing'], 'Back restores the same control, filter and scroll'),
  row(`${SRC}/navigation-menu-items/marketing.navigation-menu-item.ts`, [O, 'marketing'], 'the Marketing menu item'),
  row(`${SRC}/page-layouts/today.page-layout.ts`, [O, LD, OF, DC, PS, PU, RN, VW, HL, RP], 'اليوم'),
  row(`${SRC}/page-layouts/market.page-layout.ts`, [VW, L], 'السوق'),
  row(`${SRC}/page-layouts/money.page-layout.ts`, [RP, RTL], 'الفلوس'),
  row(`${SRC}/page-layouts/funnel.page-layout.ts`, [RP], 'القمع'),
  row(`${SRC}/jobs/buyer-history.ts`, ['buyer-priority', NU, RN, HL, RP, PS, 'realtor-line', OF, BM, DC, LD, O, PU, 'connections'], 'dated buyer evidence on the funnel'),
  row(`${SRC}/jobs/buyer-observations.ts`, [RP], "buyer observations for the funnel and monthly worksheet"),
  row(`${SRC}/front-components/buyer-history.tsx`, [RP], 'buyer timeline on the funnel'),
  row(`${SRC}/jobs/funnel-rates.ts`, [NU, RN, HL, RP, PS, 'realtor-line', OF, BM, 'connections', DC, LD, O, PU], 'the close rate and rate per step on القمع (monthly-target imports it)'),
  row(`${SRC}/logic-functions/funnel-rates.logic-function.ts`, [RP], 'the النسب route'),
  row(`${SRC}/front-components/funnel-rates.front-component.tsx`, [RP], 'the النسب widget'),
  row(`${SRC}/{jobs/inventory-gap.ts,jobs/inventory-gap-read.ts,front-components/inventory-gap.tsx}`, [RP, 'commission'], 'inventory evidence shared by Money and Today'),
  row(`${SRC}/jobs/{collection-gap,save-collection-date}.ts`, ['commission', RP], 'commission due dates and internal follow-ups'),
  row(`${SRC}/front-components/collection-gap.tsx`, ['commission', RP], 'collection evidence on Money'),
  row(`${SRC}/jobs/{monthly-target,monthly-plan}.ts`, ['commission', 'buyer-priority', NU, RN, HL, RP, PS, 'realtor-line', OF, BM, DC, LD, O, PU, 'connections'], 'the monthly target math on الفلوس, the Cairo month the market note is named by, and the realtor line nudges'),
  row(`${SRC}/logic-functions/monthly-target.logic-function.ts`, [RP], 'the الهدف الشهري and حصة النهارده route'),
  row(`${SRC}/front-components/monthly-target.front-component.tsx`, [RP], 'the الهدف الشهري widget'),
  row(`${SRC}/front-components/today-quota.front-component.tsx`, [RP], 'the حصة النهارده widget on اليوم'),
  row(`${SRC}/jobs/post-report.ts`, [RP], 'leads per post on القمع'),
  row(`${SRC}/jobs/market-note.ts`, [PS], 'the monthly market note text (post-market-note)'),
  row(`${SRC}/jobs/market-read.ts`, [L, DL, VW, PS], 'sale prices read by the area rollup and the market note'),
  row(`${SRC}/logic-functions/market-note.logic-function.ts`, [PS], 'the monthly market note job (post-market-note)'),
  row(`${SRC}/logic-functions/post-report.logic-function.ts`, [RP], 'the الإعلانات والبوستات route'),
  row(`${SRC}/front-components/post-report.front-component.tsx`, [RP], 'the الإعلانات والبوستات widget'),
  row(`${SRC}/fields/{person-source-post,leads-on-post}.field.ts`, [RP, PS, LD], 'the post a lead came from'),
  row(`${SRC}/page-layouts/charts.ts`, [RP, VW], 'chart widgets of الفلوس, القمع and السوق'),
  row(`${SRC}/page-layouts/office-tab.page-layout-tab.ts`, [BR, O, RTL], "the office's tab"),
  row(`${SRC}/page-layouts/person-market-tab.page-layout-tab.ts`, [L, BR, VW], "a person's sightings and listings"),
  row(`${SRC}/page-layouts/person-wishes-tab.page-layout-tab.ts`, [LD, OF, EV, BR, LL, DC, RF, BM], "a lead's tab"),
  // The menu: make-it-ours' sidebar-order step reads every item, plus the feature each item opens.
  row(`${SRC}/navigation-menu-items/{areas,listings,properties,sightings,market}.navigation-menu-item.ts`, [O, L, VW], 'the menu'),
  row(`${SRC}/navigation-menu-items/{calls,offices}.navigation-menu-item.ts`, [O, BR, RTL], 'the menu'),
  row(`${SRC}/navigation-menu-items/{deals,viewings,dashboards}.navigation-menu-item.ts`, [O, DL, RP], 'the menu'),
  row(`${SRC}/navigation-menu-items/{money,funnel}.navigation-menu-item.ts`, [O, RP, RTL], 'the menu'),
  row(`${SRC}/navigation-menu-items/ops-events.navigation-menu-item.ts`, [O, EV], 'the menu'),
  row(`${SRC}/navigation-menu-items/{people,tasks,today}.navigation-menu-item.ts`, [O, 'people', DC], 'the menu'),
  row(`${SRC}/navigation-menu-items/{proposals,wishes}.navigation-menu-item.ts`, [O, OF, LD], 'the menu'),
  row(`${SRC}/navigation-menu-items/variables.navigation-menu-item.ts`, [O, VR], 'the menu'),
  row(`${SRC}/navigation-menu-items/connections.navigation-menu-item.ts`, [O, 'connections'], 'the menu'),
];

// A step module's own `scope` rows (groups.mjs): files that can affect its group, added to what the rows above give.
// A new feature puts the files only it reads there, so it edits no line of this map.
RULES.push(...MODULES.flatMap((m) => (m.scope ?? []).map(({ glob, why }) => ({ glob, groups: [m.name], why, adds: true }))));

for (const glob of [
  `${SRC}/vivia/{answer,question-review,question-visibility,limited-replies,update-guards,checklist,context,media,readiness,sayable}.ts`,
  `${SRC}/{connections/page-answer,jobs/freshness,fields/type-facts,fields/property-types}.ts`,
]) RULES.push({ glob, groups: ['marketing', 'post-enquiry'], adds: true, why: 'the campaign inbox checks current Page facts and records private questions' });

RULES.push(
  { glob: `${SRC}/marketing/{results-panel.tsx,results-contract.ts}`, groups: ['media-revisions'], adds: true, why: 'comparison on the media card' },
  { glob: `${SRC}/marketing/{results,results-contract,results-evidence,enquiry}.ts`, groups: ['release-calendar'], adds: true, why: 'results on the release route' },
  { glob: `${SRC}/jobs/{buyer-history,buyer-observations,collection-gap,commission,deal-money,partner-terms,funnel-rates,monthly-plan,monthly-target}.ts`, groups: ['marketing', 'release-calendar'], adds: true, why: 'campaign results read buyer and commission history' },
  { glob: `${SRC}/{fields/person-stages,scripts/exposure}.ts`, groups: ['marketing', 'release-calendar'], adds: true, why: 'buyer milestones in cut results' },
  { glob: `${SRC}/{connections/page-answer,jobs/freshness,fields/type-facts,fields/property-types}.ts`, groups: ['release-calendar'], adds: true, why: 'enquiry evidence on the release route' },
  { glob: `${SRC}/vivia/{answer,limited-replies,checklist,context,media,readiness,sayable}.ts`, groups: ['release-calendar'], adds: true, why: 'enquiry evidence on the release route' },
);

for (const glob of [
  `${SRC}/jobs/{accepted-release,inventory-gap,inventory-gap-read,market,match,match-run,proposals,release-plan,save-collection-date}.ts`,
  `${SRC}/{command-center/crm/events,command-center/crm/labels,fields/person-buyer-stage.field,fields/person-seller-stage.field}.ts`,
]) RULES.push({ glob, groups: ['marketing', 'next-shoot'], adds: true, why: 'shoots use the current gap, pipeline and unmet wishes' });

RULES.push(
  { glob: `${SRC}/marketing/brief/{ShootBrief.tsx,draft.ts}`, groups: ['next-shoot', 'cut-results', 'media-revisions'], adds: true, why: 'the brief editor shares the campaign card' },
  { glob: `${SRC}/{vivia/answer,fields/type-facts,fields/property-types,jobs/freshness}.ts`, groups: ['media-revisions'], adds: true, why: 'the brief on the media card reads current listing facts' },
  { glob: `${SRC}/marketing/{shoot-panel.tsx,shoot-contract.ts}`, groups: ['cut-results', 'media-revisions'], adds: true, why: 'the experiment panel shares the campaign board' },
  { glob: `${SRC}/jobs/monthly-overview.ts`, groups: [RP, 'commission', 'marketing', 'next-shoot'], adds: true, why: 'shared monthly report and accepted plan' },
);
