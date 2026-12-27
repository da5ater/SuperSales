#!/usr/bin/env node
// Brings the dev workspace عقارات الأمين (accounts.json) to a known state through Twenty's own API: while Dad
// is not a member yet, Mohamed signs in and finishes Twenty's onboarding with the calls its own pages make,
// then Dad joins through the workspace invite link; CALL_ASSIGNEE_EMAIL is set to Dad and LEAD_ASSIGNEE_EMAIL to
// Mohamed when empty; and our small Arabic sample (every name ends in "(عينة)", phones +2010999900xx, no real people). Each sample row has
// a fixed id and is created only when no row with that id exists, live or in the trash, so a rerun writes
// nothing and a sample someone deleted stays deleted. The app's two jobs run once when a sample row was
// created, so the stale listing gets its call task. Everything after the sign-ups goes through the
// workspace's dev API key (workspace-key.sh), so a rerun signs nobody in. The English verify login
// (accounts.json `verify`, an Admin) joins the same way once, so verify runs never touch Mohamed's or Dad's
// language. On a dev stack only (ALAMEEN_TEST_LOGINS=1, set by up.sh) the agent and the outside agent join too and each joiner gets
// its accounts.json role: Dad شريك, the agent مندوب (#82), the outside agent وسيط من برّه (#117).
// Each member starts in its accounts.json locale; a workspace made before Arabic was the default is moved to it
// once (marker .run/arabic-default-<workspaceId>), so a later English pick in the app stays.
// Run by up.sh after app.sh. Usage: seed.mjs [--ids]   (--ids only prints the ids the handoff needs and writes nothing)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

import { appUid } from './app-id.mjs';
import { sampleId } from './sample-id.mjs';

const DEV = dirname(fileURLToPath(import.meta.url));
// ALAMEEN_BACKEND=native: the desktop shell's env file and state dir (lib.sh); otherwise alameen/dev/.env and .run.
const NATIVE = process.env.ALAMEEN_BACKEND === 'native';
const env = Object.fromEntries(readFileSync(NATIVE ? process.env.ALAMEEN_ENV_FILE : join(DEV, '.env'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s)));
const RUN = NATIVE ? env.RUN_DIR : join(DEV, '.run');
const SERVER = `http://localhost:${env.SERVER_PORT}`;
const FRONT = `http://localhost:${env.FRONT_PORT}`;
// ALAMEEN_ACCOUNTS: a box's own logins (alameen/server/deploy.sh), same shape as accounts.json.
const { ours } = JSON.parse(readFileSync(process.env.ALAMEEN_ACCOUNTS || join(DEV, 'accounts.json'), 'utf8'));

const call = async (endpoint, token, query, variables) => {
  const res = await fetch(`${SERVER}/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-locale': 'ar-SA', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors?.length) throw new Error(`${endpoint}: ${body.errors.map((e) => e.message).join(' | ')}`);
  return body.data;
};
const tokensFrom = async (loginToken) =>
  (await call('metadata', null, `mutation($t: String!, $o: String!) { getAuthTokensFromLoginToken(loginToken: $t, origin: $o) {
    tokens { accessOrWorkspaceAgnosticToken { token } } } }`, { t: loginToken, o: FRONT })).getAuthTokensFromLoginToken.tokens.accessOrWorkspaceAgnosticToken.token;
const signIn = async ({ email, password }) =>
  tokensFrom((await call('metadata', null, `mutation($e: String!, $p: String!, $o: String!) {
    getLoginTokenFromCredentials(email: $e, password: $p, origin: $o) { loginToken { token } } }`, { e: email, p: password, o: FRONT }))
    .getLoginTokenFromCredentials.loginToken.token);
const me = async (token) => (await call('metadata', token, '{ currentUser { onboardingStatus workspaceMember { id } currentWorkspace { id displayName inviteHash } } }')).currentUser;

// Twenty's onboarding, finished with the calls its own pages make: name the profile, skip the mail sync,
// skip inviting the team (Dad joins below, through the invite link).
const finishOnboarding = async (token, person) => {
  for (let i = 0; i < 5; i++) {
    const user = await me(token);
    switch (user.onboardingStatus) {
      case 'COMPLETED': return user;
      case 'PROFILE_CREATION':
        await call('metadata', token, 'mutation($i: UpdateWorkspaceMemberSettingsInput!) { updateWorkspaceMemberSettings(input: $i) }',
          { i: { workspaceMemberId: user.workspaceMember.id, update: { name: { firstName: person.firstName, lastName: person.lastName } } } });
        break;
      case 'SYNC_EMAIL': await call('metadata', token, 'mutation { skipSyncEmailOnboardingStep { success } }'); break;
      case 'INVITE_TEAM': await call('metadata', token, 'mutation { sendInvitations(emails: []) { success } }'); break;
      case 'BOOK_ONBOARDING': await call('metadata', token, 'mutation { skipBookOnboardingStep { success } }'); break;
      default: throw new Error(`${person.email}: onboarding stuck at ${user.onboardingStatus}`);
    }
  }
  throw new Error(`${person.email}: onboarding did not finish`);
};

const said = [];
const WORKSPACE = execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim();
const key = execFileSync(join(DEV, 'workspace-key.sh'), [WORKSPACE], { encoding: 'utf8' }).trim();
const gql = (query, variables) => call('graphql', key, query, variables);
const metadata = (query, variables) => call('metadata', key, query, variables);

// The sample. Times are relative to the run that creates the row. The rows below keep their numbered ids,
// a1a00000-0000-4000-8000-<object code><row>: a changed id would seed the row twice. A new row takes
// sampleId('<feature>', '<row>') from sample-id.mjs, never a new id(<block>, <row>) number (two pieces picked
// the same block at once, #166), declared beside the code that seeds it rather than at the end of this list,
// so pieces built in parallel touch different lines.
const id = (object, row) => `a1a00000-0000-4000-8000-${String(object).padStart(6, '0')}${String(row).padStart(6, '0')}`;
const AREA = { center: id(1, 1), army: id(1, 2) };
const OFFICE = { partner: id(5, 1), plain: id(5, 2), latin: id(5, 3) };
const PERSON = { owner1: id(6, 1), agent: id(6, 2), owner2: id(6, 3), buyer: id(6, 4), seller: id(6, 5) };
const PROPERTY = { flat: id(2, 1), house: id(2, 2), land: id(2, 3) };
const LISTING = { flat: id(3, 1), house: id(3, 2), stale: id(3, 3) };
const SIGHTING = { flat1: id(4, 1), flat2: id(4, 2), land: id(4, 3) };
const WISH = { flat: id(7, 1) };
const WISH_AREA = { center: id(8, 1), army: id(8, 2) };
const MEDIA = { living: id(10, 1), bedroom: id(10, 2), kitchen: id(10, 3), bath: id(10, 4), view: id(10, 5), building: id(10, 6), papers: id(10, 7),
  living2: id(10, 8), bedroom2: id(10, 9), street: id(10, 10) };
const POST = { flat: id(11, 1) };
const QUESTION = { answered: id(12, 1), open: id(12, 2) };
const VIEWING = { flat: id(9, 1), landVideo: id(9, 2) };
const DEAL = { land: id(13, 1), flatSellerOnly: id(13, 2), houseRent: id(13, 3) };
const CALL = { buyerAnswered: id(15, 1), buyerNoAnswer: id(15, 2), sellerInterested: id(15, 3) };
const PAYMENT = { landBuyerPart: id(14, 1), landSellerFull: id(14, 2), landDeposit: id(14, 3), houseBuyerFull: id(14, 4) };
const PROPOSAL = { land: id(16, 1), house: id(16, 2) };
const VARIABLE = { viewingFee: id(21, 1), freePhotos: id(21, 2) };
const DEAL_VARIABLE = { landFee: id(22, 1), rentFee: id(22, 2) };
const CALL_VARIABLE = { buyerFee: id(23, 1) };
const NURTURE = { quietOwner: id(24, 1) };
// --ids reads and prints, then exits before anything below writes.
if (process.argv.includes('--ids')) {
  const { taskTargets } = await gql(`{ taskTargets(filter: { targetListingId: { eq: "${LISTING.stale}" } }) { edges { node { task { id title dueAt } } } } }`);
  const { getPageLayouts: pageLayouts } = await metadata('{ getPageLayouts { id name } }');
  const { getViews: views } = await metadata('{ getViews { id name } }');
  console.log(JSON.stringify({
    login: { email: ours.owner.email, password: ours.owner.password, url: `${FRONT}/welcome?email=${encodeURIComponent(ours.owner.email)}` },
    workspace: WORKSPACE, today: pageLayouts.find((p) => p.name === 'اليوم')?.id ?? null, officesView: views.find((v) => v.name === 'المكاتب')?.id ?? null,
    area: AREA.center, property: PROPERTY.flat, listing: LISTING.flat, staleListing: LISTING.stale, callTask: taskTargets.edges[0]?.node.task ?? null,
    partnerOffice: OFFICE.partner, latinOffice: OFFICE.latin, person: PERSON.owner1, agent: PERSON.agent,
    media: MEDIA, post: POST.flat, questions: QUESTION,
    buyer: PERSON.buyer, seller: PERSON.seller, wish: WISH.flat, matchingListing: LISTING.flat,
    deals: DEAL, viewings: VIEWING, calls: CALL, proposals: PROPOSAL, variables: VARIABLE,
    leadsBoards: Object.fromEntries(['المشترين', 'البايعين'].map((name) => [name, views.find((v) => v.name === name)?.id ?? null])),
  }, null, 2));
  process.exit(0);
}

const members = async () => new Map((await gql('{ workspaceMembers { edges { node { id userEmail } } } }')).workspaceMembers.edges.map((e) => [e.node.userEmail, e.node.id]));
// Joins through the workspace invite link, in its own language, and finishes its onboarding.
const joinByInvite = async (workspace, person) => {
  const { signUpInWorkspace } = await call('metadata', null, `mutation($e: String!, $p: String!, $h: String!, $w: UUID!, $l: String) {
    signUpInWorkspace(email: $e, password: $p, workspaceInviteHash: $h, workspaceId: $w, locale: $l) { loginToken { token } } }`,
    { e: person.email, p: person.password, h: workspace.inviteHash, w: workspace.id, l: person.locale });
  await finishOnboarding(await tokensFrom(signUpInWorkspace.loginToken.token), person);
};
// The desktop app and the server deploy run this script on the family's real workspace: the agent test login (a
// known password) and the app's team roles are given only on a dev stack, where up.sh sets ALAMEEN_TEST_LOGINS=1.
// On a real workspace Mohamed gives the roles in Settings > Members (#82).
const TEST_LOGINS = process.env.ALAMEEN_TEST_LOGINS === '1';
// Everyone but Mohamed joins through the invite link: Dad, the agent and the outside agent (dev only, #117) and the
// verify login.
const JOINERS = [ours.dad, TEST_LOGINS ? ours.agent : null, TEST_LOGINS ? ours.outsider : null, ours.verify].filter(Boolean);
let present = await members();
let ownerToken;
if (JOINERS.some((person) => !present.has(person.email))) {
  ownerToken = await signIn(ours.owner);
  const workspace = (await finishOnboarding(ownerToken, ours.owner)).currentWorkspace;
  if (workspace.id !== WORKSPACE) throw new Error(`${ours.owner.email} signs into "${workspace.displayName}" ${workspace.id}, expected ${ours.workspace} ${WORKSPACE}`);
  for (const person of JOINERS.filter((p) => !present.has(p.email))) {
    await joinByInvite(workspace, person);
    said.push(`${person.email} joined through the invite link, in ${person.locale}`);
  }
  present = await members();
}

// Each account's role, checked apart from its join, so a grant that failed after the join is retried. A role named
// "role.<key>" is one of the app's (src/roles), found by its universalIdentifier uid(key), since a label can be
// edited in Settings; any other name is one of Twenty's own roles, by label (Admin).
const roles = (await metadata('{ getRoles { id label universalIdentifier workspaceMembers { id } } }')).getRoles;
for (const person of JOINERS.filter((p) => p.role && (TEST_LOGINS || !p.role.startsWith('role.')))) {
  const role = person.role.startsWith('role.') ? roles.find((r) => r.universalIdentifier === appUid(person.role)) : roles.find((r) => r.label === person.role);
  if (!role) throw new Error(`no role "${person.role}" in ${ours.workspace}${person.role.startsWith('role.') ? ': is the app installed (alameen/dev/app.sh)?' : ''}`);
  if (role.workspaceMembers.some((m) => m.id === present.get(person.email))) continue;
  // A role change needs a signed-in user other than the member (role.resolver.ts updateWorkspaceMemberRole).
  ownerToken ??= await signIn(ours.owner);
  await call('metadata', ownerToken, 'mutation($m: UUID!, $r: UUID!) { updateWorkspaceMemberRole(workspaceMemberId: $m, roleId: $r) { id } }',
    { m: present.get(person.email), r: role.id });
  said.push(`${person.email} is now ${role.label}`);
}

// Once per workspace: Mohamed and Dad in their accounts.json language. Never again, so a later pick stays.
const arabicMarker = join(RUN, `arabic-default-${WORKSPACE}`);
if (!existsSync(arabicMarker)) {
  for (const person of [ours.owner, ours.dad]) {
    await metadata('mutation($i: UpdateWorkspaceMemberSettingsInput!) { updateWorkspaceMemberSettings(input: $i) }',
      { i: { workspaceMemberId: present.get(person.email), update: { locale: person.locale } } });
  }
  mkdirSync(dirname(arabicMarker), { recursive: true });
  writeFileSync(arabicMarker, `${new Date().toISOString()}\n`);
  said.push(`${ours.owner.email} and ${ours.dad.email} set to ${ours.owner.locale} (once for this workspace)`);
}

const app = (await metadata('{ findManyApplications { id name } }')).findManyApplications.find((a) => a.name === 'عقارات الأمين');
if (!app) throw new Error('the alameen app is not installed on عقارات الأمين: run alameen/dev/app.sh');
// Owner calls go to Dad, lead reminders to Mohamed; each is set only while empty, so a value set in Settings stays.
const variables = (await metadata(`{ findOneApplication(id: "${app.id}") { applicationVariables { key value } } }`))
  .findOneApplication.applicationVariables;
for (const [key, email] of [['CALL_ASSIGNEE_EMAIL', ours.dad.email], ['LEAD_ASSIGNEE_EMAIL', ours.owner.email]]) {
  if (variables.find((v) => v.key === key)?.value) continue;
  await metadata('mutation($k: String!, $v: String!, $a: UUID!) { updateOneApplicationVariable(key: $k, value: $v, applicationId: $a) }',
    { k: key, v: email, a: app.id });
  said.push(`${key} set to ${email}`);
}

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
const egp = (amount) => ({ amountMicros: amount * 1e6, currencyCode: 'EGP' });
const phone = (n) => ({ primaryPhoneNumber: `10999900${n}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' });

// A 16x16 PNG of one colour: each sample photo a different colour, so no two files have the same bytes.
const png = ([r, g, b]) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(16, 0);
  header.writeUInt32BE(16, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: 16 }, () => Buffer.from([0, ...Array.from({ length: 16 }, () => [r, g, b]).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};
// A 1600x1200 PNG of a plain room: a wall shading down to the floor line, a floor, a pane and a door, in
// the given colour. Real photos are this size, so the gallery and its viewer show what they will in use.
// Each row is stored as differences from the pixel to its left (PNG filter 1), so flat runs cost nothing.
const scene = ([r, g, b]) => {
  const [width, height] = [1600, 1200];
  const floorY = 820;
  const pane = { x0: 520, x1: 1080, y0: 200, y1: 620 };
  const door = { x0: 1240, x1: 1480, y0: 320, y1: floorY };
  const shade = (value, factor) => Math.max(0, Math.min(255, Math.round(value * factor)));
  const pixel = (x, y) => {
    if (y >= floorY) return [shade(r, 0.55), shade(g, 0.5), shade(b, 0.45)];
    if (x >= pane.x0 && x < pane.x1 && y >= pane.y0 && y < pane.y1) {
      const frame = x < pane.x0 + 16 || x >= pane.x1 - 16 || y < pane.y0 + 16 || y >= pane.y1 - 16 || Math.abs(x - 800) < 8;
      return frame ? [245, 245, 240] : [shade(150, 1 + y / 3000), shade(200, 1 + y / 3000), 240];
    }
    if (x >= door.x0 && x < door.x1 && y >= door.y0) return [shade(r, 0.7), shade(g, 0.6), shade(b, 0.5)];
    const light = 1.15 - (y / floorY) * 0.3;
    return [shade(r, light), shade(g, light), shade(b, light)];
  };
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const start = y * (1 + width * 3);
    rows[start] = 1;
    let previous = [0, 0, 0];
    for (let x = 0; x < width; x += 1) {
      const current = pixel(x, y);
      for (let channel = 0; channel < 3; channel += 1) rows[start + 1 + x * 3 + channel] = (current[channel] - previous[channel]) & 255;
      previous = current;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
};
const MEDIA_FILE_FIELD = appUid('media.file');
const photo = (key, name, shot, rgb, sortOrder = 1, bytes = png(rgb)) => ({
  id: MEDIA[key], name, kind: 'PHOTO', stage: 'EDITED', shot, sortOrder, visibility: 'PUBLIC', listingId: LISTING.flat, png: { bytes, label: `${key}.png` },
});

const flatQuestion = 'ينفع نعاين شقة وسط البلد بعد العصر؟ (عينة)';
const flatAskedAt = daysAgo(1);

const anyState = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
const landBuyerId = sampleId('buyer-history', 'landBuyer');
const { people, opsEvents } = await gql(`{
  people(filter: { id: { in: ["${PERSON.buyer}", "${landBuyerId}"] }, ${anyState} }) {
    edges { node { id createdAt deletedAt name { firstName lastName } buyerStage } }
  }
  opsEvents(filter: { subjectId: { eq: "${PERSON.buyer}" }, eventType: { eq: "crm.lead.stage_changed" }, ${anyState} }, first: 1) {
    edges { node { id } }
  }
}`);
const hala = people.edges.find(({ node }) => node.id === PERSON.buyer)?.node;
const salma = people.edges.find(({ node }) => node.id === landBuyerId)?.node;
const legacy = hala && !salma;
const landBuyer = legacy ? { id: PERSON.buyer, name: 'هالة' } : { id: landBuyerId, name: 'سلمى' };
const halaName = { firstName: 'هالة', lastName: '(عينة)' };
const contactedAt = !legacy && hala ? hala.createdAt : daysAgo(6);
const afterContact = (days) => new Date(Date.parse(contactedAt) + days * 86400000).toISOString();
const qualify = !opsEvents.edges.length && (!hala || (salma && !salma.deletedAt && !hala.deletedAt && hala.buyerStage === 'QUALIFIED'
  && hala.name?.firstName === halaName.firstName && hala.name.lastName === halaName.lastName));
const SAMPLE = [
  ['areas', 'Area', [
    { id: AREA.center, name: 'وسط البلد - دسوق (عينة)', ring: 'DESOUK_CITY' },
    { id: AREA.army, name: 'شارع الجيش - دسوق (عينة)', ring: 'DESOUK_CITY' },
  ]],
  ['companies', 'Company', [
    { id: OFFICE.partner, name: 'مكتب النور للعقارات (عينة)', officeType: 'OFFICE', relationship: 'PARTNER', areaId: AREA.center, phones: phone('01') },
    { id: OFFICE.plain, name: 'مكتب السلام (عينة)', officeType: 'OFFICE', relationship: 'NONE', areaId: AREA.army, phones: phone('02') },
    // A Latin name on an Arabic page: the <bdi> case (it must read as one run, aligned right).
    { id: OFFICE.latin, name: 'Delta Homes (عينة)', officeType: 'OFFICE', relationship: 'NONE', areaId: AREA.center, phones: phone('03') },
  ]],
  ['people', 'Person', [
    { id: PERSON.owner1, name: { firstName: 'أحمد', lastName: '(عينة)' }, phones: phone('11') },
    { id: PERSON.agent, name: { firstName: 'سعيد', lastName: '(عينة)' }, phones: phone('12'), companyId: OFFICE.partner },
    { id: PERSON.owner2, name: { firstName: 'محمود', lastName: '(عينة)' }, phones: phone('13') },
    ...(legacy ? [] : [{ id: landBuyerId, name: { firstName: landBuyer.name, lastName: '(عينة)' }, phones: phone('16'),
      buyerStage: 'DEAL', leadSource: 'GROUP', referredById: PERSON.owner1, createdAt: daysAgo(9) }]),
    // A buyer whose wish (below) the flat listing meets (Ahmed sent her to us, #67), and a seller not listed yet.
    { id: PERSON.buyer, name: halaName, createdAt: contactedAt, phones: phone('14'), buyerStage: 'QUALIFIED', temperature: 'HOT',
      leadSource: 'GROUP', followUpAt: daysAgo(0),
      referredById: PERSON.owner1,
      // Agreed on WhatsApp five days ago and joined the leads group and the broadcast list (#63).
      whatsappConsentAt: daysAgo(5).slice(0, 10), whatsappConsentHow: 'WHATSAPP', inLeadsGroup: true, onBroadcastList: true },
    { id: PERSON.seller, name: { firstName: 'عادل', lastName: '(عينة)' }, phones: phone('15'), sellerStage: 'CALL', temperature: 'WARM',
      leadSource: 'SIGN', priceWanted: egp(2_500_000) },
    // A seller who did not list with us, added 45 days ago and never called since: on تواصل شهري once nurture runs.
    { id: NURTURE.quietOwner, name: { firstName: 'سامي', lastName: '(عينة)' }, phones: phone('68'), sellerStage: 'LOST', createdAt: daysAgo(45) },
  ]],
  ['properties', 'Property', [
    { id: PROPERTY.flat, name: 'شقة ١٢٠ متر - وسط البلد (عينة)', propertyType: 'APARTMENT', areaId: AREA.center, sizeM2: 120, finishing: 'LUX', licenceStatus: 'LICENSED' },
    { id: PROPERTY.house, name: 'بيت دورين - شارع الجيش (عينة)', propertyType: 'HOUSE', areaId: AREA.army, sizeM2: 200 },
    { id: PROPERTY.land, name: 'أرض مباني ٣٠٠ متر (عينة)', propertyType: 'BUILDING_LAND', areaId: AREA.army, sizeM2: 300 },
  ]],
  ['listings', 'Listing', [
    { id: LISTING.flat, name: 'بيع شقة وسط البلد (عينة)', propertyId: PROPERTY.flat, ownerId: PERSON.owner1, dealType: 'SALE', status: 'AVAILABLE',
      askingPrice: egp(1_800_000), listedAt: daysAgo(20), lastConfirmedAt: daysAgo(3) },
    { id: LISTING.house, name: 'إيجار بيت شارع الجيش (عينة)', propertyId: PROPERTY.house, ownerId: PERSON.owner2, dealType: 'RENT', status: 'AVAILABLE',
      askingPrice: egp(6_000), listedAt: daysAgo(10), lastConfirmedAt: daysAgo(5) },
    // Last confirmed 31 days ago: the freshness job turns it محتاج تأكيد and gives it a call task due today.
    { id: LISTING.stale, name: 'بيع أرض مباني (عينة)', propertyId: PROPERTY.land, ownerId: PERSON.owner2, dealType: 'SALE', status: 'AVAILABLE',
      askingPrice: egp(3_000_000), listedAt: daysAgo(40), lastConfirmedAt: daysAgo(31) },
  ]],
  ['sightings', 'Sighting', [
    { id: SIGHTING.flat1, name: 'بوست شقة وسط البلد (عينة)', propertyId: PROPERTY.flat, posterId: PERSON.agent, source: 'FACEBOOK_GROUP',
      dealType: 'SALE', priceUnit: 'TOTAL', price: egp(1_750_000), seenAt: daysAgo(10) },
    { id: SIGHTING.flat2, name: 'شقة وسط البلد عند مكتب تاني (عينة)', propertyId: PROPERTY.flat, source: 'OTHER_OFFICE',
      dealType: 'SALE', priceUnit: 'PER_M2', price: egp(15_000), seenAt: daysAgo(4) },
    { id: SIGHTING.land, name: 'يافطة أرض شارع الجيش (عينة)', propertyId: PROPERTY.land, source: 'SIGN',
      dealType: 'SALE', priceUnit: 'TOTAL', price: egp(3_200_000), seenAt: daysAgo(6) },
  ]],
  ...(TEST_LOGINS ? [
    ['groupPosts', 'GroupPost', [{
      id: sampleId('flat-handoff', 'original'), name: 'شقة للبيع في وسط البلد (عينة)',
      sightingId: SIGHTING.flat1, officeId: OFFICE.partner, postedAt: daysAgo(11), label: 'LISTING',
    }]],
    ['listingQuestions', 'ListingQuestion', [{
      id: sampleId('flat-handoff', 'question'), listingId: LISTING.flat, askedById: PERSON.buyer,
      question: flatQuestion, askedAt: flatAskedAt,
    }]],
    ['calls', 'Call', [{
      id: sampleId('flat-handoff', 'conversation'), personId: PERSON.buyer, channel: 'VIVIA',
      calledAt: flatAskedAt, name: flatQuestion, outcome: 'SPOKE',
    }]],
  ] : []),
  // An apartment in either area for 1.5M to 2M cash: the flat listing (1.8M, وسط البلد) and its two posts match.
  ['wishes', 'Wish', [
    { id: WISH.flat, name: 'شقة في وسط البلد أو شارع الجيش (عينة)', buyerId: PERSON.buyer, dealType: 'SALE', propertyTypes: ['APARTMENT'],
      budgetMin: egp(1_500_000), budgetMax: egp(2_000_000), paymentMode: 'CASH' },
  ]],
  ['wishAreas', 'WishArea', [
    { id: WISH_AREA.center, name: 'وسط البلد - دسوق (عينة)', wishId: WISH.flat, areaId: AREA.center },
    { id: WISH_AREA.army, name: 'شارع الجيش - دسوق (عينة)', wishId: WISH.flat, areaId: AREA.army },
  ]],
  // The flat listing's فيفيا tab: six small public photos, one per shot, three full-size ones (a second
  // ريسبشن and أوضة نوم, and الشارع), and an internal paper scan the photos table and Vivia never show; one
  // post with a link; one answered and one open question.
  ['medias', 'Media', [
    photo('living', 'ريسبشن (عينة)', 'LIVING_ROOM', [200, 180, 150]),
    photo('bedroom', 'أوضة نوم (عينة)', 'BEDROOM', [150, 170, 210]),
    photo('kitchen', 'مطبخ (عينة)', 'KITCHEN', [230, 230, 220]),
    photo('bath', 'حمام (عينة)', 'BATH', [120, 200, 210]),
    photo('view', 'فيو (عينة)', 'VIEW', [90, 160, 230]),
    photo('building', 'العمارة من برة (عينة)', 'BUILDING', [170, 120, 90]),
    photo('living2', 'ريسبشن ٢ (عينة)', 'LIVING_ROOM', [214, 196, 168], 2, scene([214, 196, 168])),
    photo('bedroom2', 'أوضة نوم ٢ (عينة)', 'BEDROOM', [176, 190, 220], 2, scene([176, 190, 220])),
    photo('street', 'الشارع (عينة)', 'STREET', [196, 186, 160], 1, scene([196, 186, 160])),
    { id: MEDIA.papers, name: 'عقد الشقة (عينة)', kind: 'DOCUMENT', stage: 'RAW', shot: 'PAPERS', visibility: 'INTERNAL',
      listingId: LISTING.flat, propertyId: PROPERTY.flat, png: { bytes: png([250, 250, 250]), label: 'papers.png' } },
  ]],
  ['posts', 'Post', [
    { id: POST.flat, name: 'ريل شقة وسط البلد (عينة)', listingId: LISTING.flat, channel: 'FB_PAGE', postType: 'REEL',
      url: { primaryLinkUrl: 'https://example.com/alameen/posts/flat-sample', primaryLinkLabel: '' }, postedAt: daysAgo(2), ctaKeyword: 'شقة١٢٠' },
  ]],
  ['listingQuestions', 'ListingQuestion', [
    { id: QUESTION.answered, listingId: LISTING.flat, question: 'الشقة فيها عداد غاز؟ (عينة)', answer: 'أيوه، عداد غاز متركب', askedAt: daysAgo(1) },
    { id: QUESTION.open, listingId: LISTING.flat, question: 'ينفع تقسيط على ٥ سنين؟ (عينة)', askedAt: daysAgo(1) },
  ]],
  // B11 (before the viewings, which link the call a fee was agreed on, #69): two calls to the buyer (one unanswered) and one to the seller, so the funnel's call chart has something to count.
  ['calls', 'Call', [
    { id: CALL.buyerAnswered, name: 'مكالمة هالة (عينة)', personId: PERSON.buyer, calledAt: afterContact(2), channel: 'PHONE', outcome: 'INTERESTED' },
    { id: CALL.buyerNoAnswer, name: 'مكالمة هالة التانية (عينة)', personId: PERSON.buyer, calledAt: afterContact(1), channel: 'PHONE', outcome: 'NO_ANSWER' },
    { id: CALL.sellerInterested, name: 'مكالمة عادل (عينة)', personId: PERSON.seller, calledAt: daysAgo(2), channel: 'WHATSAPP', outcome: 'INTERESTED' },
  ]],
  // One in person, done, its 1% fee agreed on Hala's call the day before; one by video, booked for tomorrow with
  // no fee agreed yet, so اليوم and معاينات من غير عمولة flag it (#69).
  ['viewings', 'Viewing', [
    { id: VIEWING.flat, name: 'هالة تعاين شقة وسط البلد (عينة)', startsAt: afterContact(3), status: 'DONE', mode: 'IN_PERSON', outcome: 'INTERESTED',
      buyerId: PERSON.buyer, propertyId: PROPERTY.flat, listingId: LISTING.flat, feePercent: 1, feeAgreedAt: afterContact(2), feeCallId: CALL.buyerAnswered },
    { id: VIEWING.landVideo, name: `${landBuyer.name} تشوف الأرض فيديو (عينة)`, startsAt: daysAgo(-1), status: 'BOOKED', mode: 'VIDEO',
      buyerId: landBuyer.id, propertyId: PROPERTY.land, listingId: LISTING.stale },
  ]],
  // A closed sale at 1% each side (buyer paid part, seller all, plus a deposit), a sale where only the seller
  // pays us (the buyer came through the partner office), and a rent with agreed amounts, the tenant paid in full.
  ['deals', 'Deal', [
    { id: DEAL.land, name: `بيع الأرض ل${landBuyer.name} (عينة)`, stage: 'CLOSED', dealType: 'SALE', propertyId: PROPERTY.land, listingId: LISTING.stale,
      buyerId: landBuyer.id, sellerId: PERSON.owner2, soldPrice: egp(3_000_000), askingPrice: egp(3_000_000), agreedAt: daysAgo(2),
      buyerFoundVia: 'GROUP', propertyFoundVia: 'SIGN',
      referrerId: PERSON.owner1, referralReward: egp(5_000), referralRewardStatus: 'OWED' },
    { id: DEAL.flatSellerOnly, name: 'بيع الشقة لمشتري مكتب النور (عينة)', stage: 'CONTRACT_SIGNED', dealType: 'SALE', propertyId: PROPERTY.flat,
      listingId: LISTING.flat, sellerId: PERSON.owner1, partnerOfficeId: OFFICE.partner, soldPrice: egp(1_750_000), agreedAt: daysAgo(1),
      buyerPercent: 0, sellerPercent: 2 },
    { id: DEAL.houseRent, name: 'إيجار البيت (عينة)', stage: 'AGREED', dealType: 'RENT', propertyId: PROPERTY.house, listingId: LISTING.house,
      sellerId: PERSON.owner2, soldPrice: egp(6_000), buyerAgreedAmount: egp(6_000), sellerAgreedAmount: egp(3_000), agreedAt: daysAgo(1) },
  ]],
  ['dealPayments', 'DealPayment', [
    { id: PAYMENT.landBuyerPart, name: `جزء عمولة ${landBuyer.name} (عينة)`, dealId: DEAL.land, purpose: 'BUYER_COMMISSION', amount: egp(10_000), paidAt: daysAgo(2), method: 'CASH' },
    { id: PAYMENT.landSellerFull, name: 'عمولة محمود (عينة)', dealId: DEAL.land, purpose: 'SELLER_COMMISSION', amount: egp(30_000), paidAt: daysAgo(1), method: 'INSTAPAY' },
    { id: PAYMENT.landDeposit, name: 'عربون الأرض (عينة)', dealId: DEAL.land, purpose: 'DEPOSIT', amount: egp(100_000), paidAt: daysAgo(3), method: 'CASH' },
    { id: PAYMENT.houseBuyerFull, name: 'عمولة المستأجر (عينة)', dealId: DEAL.houseRent, purpose: 'BUYER_COMMISSION', amount: egp(6_000), paidAt: daysAgo(0), method: 'WALLET' },
  ]],
  // #73: the flat went to the partner office at 50% before it sold; the seller-only deal on it leaves its partner
  // percent empty, so deal-money fills 50 from here. We paid the office part of its share.
  ['listingShares', 'ListingShare', [
    { id: sampleId('splits', 'flatToPartner'), name: 'مكتب النور للعقارات (عينة) ← بيع شقة وسط البلد (عينة)', listingId: LISTING.flat, officeId: OFFICE.partner,
      sharePercent: 50, sharedAt: daysAgo(20), notes: 'اتفقنا قبل ما نبعته (عينة)' },
  ]],
  ['dealPayments', 'DealPayment', [
    { id: sampleId('splits', 'flatPartnerPayout'), name: 'جزء نصيب مكتب النور (عينة)', dealId: DEAL.flatSellerOnly, purpose: 'PARTNER_PAYOUT',
      amount: egp(10_000), paidAt: daysAgo(0), method: 'CASH' },
  ]],
  ['proposals', 'Proposal', [
    { id: PROPOSAL.land, name: `${landBuyer.name} (عينة) ← بيع أرض مباني (عينة)`, buyerId: landBuyer.id, listingId: LISTING.stale, proposedAt: daysAgo(8), outcome: 'INTERESTED' },
    { id: PROPOSAL.house, name: 'هالة (عينة) ← إيجار بيت شارع الجيش (عينة)', buyerId: PERSON.buyer, listingId: LISTING.house, proposedAt: daysAgo(6), outcome: 'NOT_INTERESTED',
      note: 'عايزة شقة مش بيت (عينة)' },
  ]],
  // B12: one variable under test, live on two deals and one call, so its page counts 2 deals; one still an idea.
  ['variables', 'Variable', [
    { id: VARIABLE.viewingFee, name: 'رسوم معاينة ٥٠٠ جنيه (عينة)', status: 'TESTING', keepRule: 'نص المعاينات أو أكتر تبقى جادة',
      dropRule: 'المعاينات تقل للنص', checkAfter: daysAgo(-14).slice(0, 10), testLog: 'بدأنا نطلبها مع كل معاينة' },
    { id: VARIABLE.freePhotos, name: 'تصوير ببلاش للبايع (عينة)', status: 'IDEA', keepRule: 'بايع من كل ٣ يقبل', dropRule: 'محدش يفرق معاه' },
  ]],
  ['dealVariables', 'DealVariable', [
    { id: DEAL_VARIABLE.landFee, name: 'رسوم معاينة الأرض (عينة)', dealId: DEAL.land, variableId: VARIABLE.viewingFee },
    { id: DEAL_VARIABLE.rentFee, name: 'المستأجر دفعها من غير نقاش (عينة)', dealId: DEAL.houseRent, variableId: VARIABLE.viewingFee },
  ]],
  ['callVariables', 'CallVariable', [
    { id: CALL_VARIABLE.buyerFee, name: 'قلناها قبل ما نحدد معاد (عينة)', callId: CALL.buyerAnswered, variableId: VARIABLE.viewingFee },
  ]],
];

// Uploads a sample file the way Twenty's own upload does; the record then links it with { fileId, label }.
const upload = async ({ bytes, label }) => {
  const form = new FormData();
  form.append('operations', JSON.stringify({
    query: 'mutation($file: Upload!, $field: String!) { uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }',
    variables: { file: null, field: MEDIA_FILE_FIELD },
  }));
  form.append('map', JSON.stringify({ 0: ['variables.file'] }));
  form.append('0', new Blob([bytes], { type: 'image/png' }), label);
  const res = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'x-apollo-operation-name': 'upload' }, body: form });
  const body = await res.json();
  if (body.errors?.length) throw new Error(`upload ${label}: ${body.errors.map((e) => e.message).join(' | ')}`);
  return [{ fileId: body.data.uploadFilesFieldFileByUniversalIdentifier.id, label }];
};
const literal = (v) => JSON.stringify(v).replace(/"(\w+)":/g, '$1:');
const ENUMS = new Set(['label', 'ring', 'officeType', 'relationship', 'propertyType', 'finishing', 'licenceStatus', 'dealType', 'status', 'source', 'priceUnit',
  'buyerStage', 'sellerStage', 'leadSource', 'temperature', 'paymentMode', 'propertyTypes',
  'kind', 'stage', 'shot', 'visibility', 'channel', 'postType', 'mode', 'outcome', 'buyerFoundVia', 'propertyFoundVia', 'purpose', 'method',
  'referralRewardStatus']);
const enumValue = (v) => (Array.isArray(v) ? `[${v.join(', ')}]` : v);
const input = (row) => `{ ${Object.entries(row).map(([k, v]) => `${k}: ${ENUMS.has(k) ? enumValue(v) : literal(v)}`).join(', ')} }`;

let created = 0;
for (const [plural, singular, rows] of SAMPLE) {
  const ids = rows.map((r) => r.id);
  const found = new Set((await gql(`{ ${plural}(filter: { id: { in: ${JSON.stringify(ids)} }, ${anyState} }) { edges { node { id } } } }`))[plural].edges.map((e) => e.node.id));
  for (const { png: file, ...row } of rows.filter((r) => !found.has(r.id))) {
    await gql(`mutation { create${singular}(data: ${input(file ? { ...row, file: await upload(file) } : row)}) { id } }`);
    created++;
  }
}
if (created || TEST_LOGINS || qualify) {
  if (created) said.push(`${created} sample row(s) created`);
  const fns = (await metadata('{ findManyLogicFunctions { id name } }')).findManyLogicFunctions;
  const jobs = created ? ['listing-freshness', 'deal-money', 'area-price-rollup', 'match-nightly', 'nurture'] : [];
  if (TEST_LOGINS) jobs.push('listing-readiness', 'office-nightly');
  const runJob = async (name, payload = {}) => {
    const fn = fns.find((f) => f.name === name);
    if (!fn) throw new Error(`no logic function ${name}: is the app installed?`);
    const { executeOneLogicFunction: r } = await metadata('mutation($i: ExecuteOneLogicFunctionInput!) { executeOneLogicFunction(input: $i) { status error } }',
      { i: { id: fn.id, payload } });
    if (r.status !== 'SUCCESS') throw new Error(`${name} ended ${r.status}: ${JSON.stringify(r.error)}`);
    said.push(`ran ${name}`);
  };
  for (const name of jobs) await runJob(name);
  if (qualify) {
    const before = { name: halaName, buyerStage: 'STARTED', sellerStage: null, createdAt: contactedAt, updatedAt: contactedAt };
    const after = { ...before, buyerStage: 'QUALIFIED', updatedAt: afterContact(2.5) };
    await runJob('crm-lead-stage-changed', {
      name: 'person.updated', recordId: PERSON.buyer, properties: { before, after, updatedFields: ['buyerStage'] },
    });
  }
}
console.log(said.length ? said.join('; ') : 'the sample, Dad and the assignee emails are already in place');
