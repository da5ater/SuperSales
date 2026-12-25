// Steps for the موثّق badge on a listing (features/trust.md, #114 slice 1): three dated parts (papers seen on the
// property, our visit approved by Mohamed, the owner's last confirmation), the end date the listing-trust functions
// write, its lapse, and the صورة الزيارة decision only the Admin may approve or put off. API-level, plus one look at
// the row on اليوم. Every state is proved by reading the server back, polling with a deadline for the async trigger
// functions.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { appUid } from '../../../alameen/dev/app-id.mjs';
import { OURS, untilServer, workspaceApi } from './api.mjs';
import { png } from './listing-media.mjs';
import { decisionRow, expectDecision, openToday } from './today.mjs';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const decisionKey = (listingId) => `crm.visit.approve.${listingId}`;
// src/trust/badge.ts visitKey: the visit an approval is for, its time and photo.
const visitKey = (visitedAt, fileId) => `${new Date(visitedAt).toISOString()}|${fileId}`;
const VISIT_PHOTO_FIELD = appUid('listing.visitPhoto');
// What Twenty answers a write to a field the role may read but not update (twenty-server permissions.utils.ts).
const FIELD_REFUSED = (error) => error.extensions?.subCode === 'PERMISSION_DENIED' || /does not have permission/.test(error.message);
const CANNOT_APPROVE = 'مش مسموحلك توافق على القرار ده';
const CANNOT_PUT_OFF = 'مش مسموحلك تأجل أو تتخطى القرار ده';

export const trustSteps = ({ SERVER, DEV, shot }) => {
  const run = Date.now();
  const { graphql, route, removeEventsAbout, runJob, signIn } = workspaceApi({ SERVER, DEV });
  const gql = (query) => graphql(OURS, query);
  const made = { listings: [], properties: [], keys: [] };
  const probe = {};

  const listingOf = async (id) =>
    (await gql(`{ listing(filter: { id: { eq: "${id}" } }) { id name status dealType lastConfirmedAt visitedAt visitPhoto { fileId } visitApprovedAt visitApprovedFor trustedUntil } }`)).listing;
  const plus = (iso, days) => new Date(Date.parse(iso) + days * DAY).getTime();
  // trustedUntil as the trust functions should leave it: null, or this moment.
  const untilTrusted = (what, want) =>
    untilServer(what, () => listingOf(probe.listing), (got) => (want === null ? got.trustedUntil === null : got.trustedUntil !== null && Date.parse(got.trustedUntil) === want), { seconds: 45 });
  const queueItem = async (key, account) => (await route('/decisions', { limit: 100_000 }, account)).items.find((item) => item.key === key) ?? null;
  // The decision, once it asks about exactly this visit.
  const untilAsked = (what, key) => untilServer(what, () => queueItem(probe.key), (item) => item !== null && item.version === key, { seconds: 45 });

  // A visit photo, uploaded the way Twenty's own upload does (as listing-media.mjs does for a Media).
  const uploadPhoto = async () => {
    const token = execFileSync(join(DEV, 'workspace-key.sh'), [execFileSync(join(DEV, 'workspace-id.sh'), ['ours'], { encoding: 'utf8' }).trim()], { encoding: 'utf8' }).trim();
    const form = new FormData();
    form.append('operations', JSON.stringify({
      query: 'mutation($file: Upload!, $field: String!) { uploadFilesFieldFileByUniversalIdentifier(file: $file, fieldMetadataUniversalIdentifier: $field) { id } }',
      variables: { file: null, field: VISIT_PHOTO_FIELD },
    }));
    form.append('map', JSON.stringify({ 0: ['variables.file'] }));
    form.append('0', new Blob([png([40, 120, 200])], { type: 'image/png' }), `visit-${run}.png`);
    const res = await fetch(`${SERVER}/metadata`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-apollo-operation-name': 'upload' }, body: form });
    const body = await res.json();
    if (body.errors?.length) throw new Error(`upload the visit photo: ${body.errors.map((e) => e.message).join(' | ')}`);
    return body.data.uploadFilesFieldFileByUniversalIdentifier.id;
  };

  // GraphQL as a member (alameen/dev/accounts.json `ours.<account>`), answering errors too.
  const asMember = async (account, query) => {
    const res = await fetch(`${SERVER}/graphql`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await signIn(account)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    return res.json();
  };

  const removeProbes = async () => {
    const remove = async (plural, ids) => {
      if (ids.length) await gql(`mutation { delete${plural}(filter: { id: { in: ${JSON.stringify(ids)} } }) { id } }`);
    };
    await remove('Listings', made.listings);
    await remove('Properties', made.properties);
    if (made.keys.length) await gql(`mutation { deleteDecisionMarks(filter: { name: { in: ${JSON.stringify(made.keys)} } }) { id } }`);
    await removeEventsAbout([...made.listings, ...made.properties]);
  };

  const steps = [
    {
      // Papers seen and confirmed now, but no visit yet: no badge. A visit (time and photo) is still no badge, and
      // asks Mohamed (صورة الزيارة) on اليوم about exactly that visit.
      name: 'trust-visit-decision',
      async run({ page }) {
        const now = new Date().toISOString();
        probe.property = (await gql(`mutation { createProperty(data: { name: ${JSON.stringify(`عقار موثّق تجربة ${run}`)}, propertyType: APARTMENT,
          sizeM2: 120, papersCheckedAt: "${now}" }) { id } }`)).createProperty.id;
        made.properties.push(probe.property);
        probe.listing = (await gql(`mutation { createListing(data: { name: ${JSON.stringify(`عرض موثّق تجربة ${run}`)}, propertyId: "${probe.property}",
          dealType: SALE, status: AVAILABLE, lastConfirmedAt: "${now}" }) { id } }`)).createListing.id;
        made.listings.push(probe.listing);
        probe.key = decisionKey(probe.listing);
        made.keys.push(probe.key);

        probe.photo = await uploadPhoto();
        probe.visitedAt = new Date(Date.now() - HOUR).toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { visitedAt: "${probe.visitedAt}", visitPhoto: [{ fileId: "${probe.photo}", label: "visit.png" }] }) { id } }`);
        probe.item = await untilAsked('the صورة الزيارة decision in the queue route', visitKey(probe.visitedAt, probe.photo));
        if (probe.item.type !== 'visit.approve' || probe.item.approveLabel !== 'الصورة تمام') throw new Error(`the visit decision reads ${JSON.stringify(probe.item)}`);
        // A per-edit run leaves nothing to watch (a hidden lane keeps no jobRun), so run the same function on this
        // listing now: it must read it and leave the badge off.
        const ran = await runJob('listing-trust', { recordId: probe.listing });
        if (ran?.read !== 1) throw new Error(`listing-trust on the probe answered ${JSON.stringify(ran)}`);
        const before = await listingOf(probe.listing);
        // Twenty reads an empty TEXT field back as "", never null.
        if (before.trustedUntil !== null || before.visitApprovedFor) throw new Error(`an unapproved visit badged the listing: ${JSON.stringify(before)}`);

        await openToday(page);
        await expectDecision(page, probe.key, 'the صورة الزيارة row in القرارات');
        const row = decisionRow(page, probe.key).first();
        for (const text of ['Visit photo', 'Approve photo']) {
          if (!(await row.getByText(text, { exact: true }).count())) throw new Error(`the visit row on اليوم has no "${text}"`);
        }
        await shot(page, 'trust-visit-decision');
      },
    },
    {
      // A seat edits listings, reads the approval, but cannot write it: not through the API, and not through the
      // queue route, where it may neither approve the item nor skip it out of Mohamed's sight.
      name: 'trust-seat-cannot-approve',
      async run() {
        const listing = await listingOf(probe.listing);
        const harmless = await asMember('agent', `mutation { updateListing(id: "${probe.listing}", data: { name: ${JSON.stringify(listing.name)} }) { id } }`);
        if (harmless.errors?.length) throw new Error(`the agent cannot edit the listing at all: ${harmless.errors.map((e) => e.message).join(' | ')}`);
        for (const [field, value] of [['visitApprovedAt', new Date().toISOString()], ['visitApprovedFor', probe.item.version]]) {
          const direct = await asMember('agent', `mutation { updateListing(id: "${probe.listing}", data: { ${field}: ${JSON.stringify(value)} }) { id } }`);
          if (!direct.errors?.some(FIELD_REFUSED)) throw new Error(`the agent's write of ${field} answered ${JSON.stringify(direct).slice(0, 300)}`);
        }
        const read = await asMember('agent', `{ listing(filter: { id: { eq: "${probe.listing}" } }) { visitApprovedAt visitApprovedFor trustedUntil } }`);
        if (read.errors?.length) throw new Error(`the agent cannot read the badge fields: ${read.errors.map((e) => e.message).join(' | ')}`);

        const row = await queueItem(probe.key, 'agent');
        if (!row || row.approveLabel !== null) throw new Error(`the agent's queue row reads ${JSON.stringify(row)}`);
        const approve = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version }, 'agent');
        if (approve.ok !== false || approve.reason !== CANNOT_APPROVE) throw new Error(`the agent's approve answered ${JSON.stringify(approve)}`);
        // Skip and snooze as the partner (dad): he may write the queue's marks, so only the approve-fields rule
        // stops him; the salesperson is already stopped by his read-only marks.
        for (const body of [{ action: 'skip' }, { action: 'snooze', until: new Date(Date.now() + 3_600_000).toISOString() }]) {
          const putOff = await route('/decisions/act', { key: probe.key, version: probe.item.version, ...body }, 'dad');
          if (putOff.ok !== false || putOff.reason !== CANNOT_PUT_OFF) throw new Error(`dad's ${body.action} answered ${JSON.stringify(putOff)}`);
        }
        const after = await listingOf(probe.listing);
        if (after.visitApprovedAt !== null || after.visitApprovedFor) throw new Error(`the approval reads ${JSON.stringify(after)} after the agent tried`);
        if (!(await queueItem(probe.key))) throw new Error('the agent hid the visit decision from the Admin');
      },
    },
    {
      // Mohamed's الصورة تمام (the verify login is an Admin) completes the three parts: the badge holds 30 days from
      // the confirmation of a sale.
      name: 'trust-approve',
      async run() {
        const answer = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version });
        if (answer.ok !== true) throw new Error(`الصورة تمام answered ${JSON.stringify(answer)}`);
        const listing = await listingOf(probe.listing);
        if (listing.visitApprovedFor !== probe.item.version || !listing.visitApprovedAt) throw new Error(`the approval reads ${JSON.stringify(listing)}`);
        await untilTrusted('trustedUntil = lastConfirmedAt + 30 days', plus(listing.lastConfirmedAt, 30));
        if (await queueItem(probe.key)) throw new Error('the approved visit is still in the queue route');
        const again = await route('/decisions/act', { key: probe.key, action: 'approve', version: probe.item.version });
        if (again.ok !== false) throw new Error(`a second الصورة تمام answered ${JSON.stringify(again)}`);
      },
    },
    {
      // A visit time moved after the approval (a photo taken earlier but uploaded later) is another visit: the badge
      // drops and Mohamed is asked again; approving the new one brings the badge back.
      name: 'trust-visit-changed',
      async run() {
        const earlier = new Date(Date.parse(probe.visitedAt) - 2 * HOUR).toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { visitedAt: "${earlier}" }) { id } }`);
        await untilTrusted('no end date once the approved visit changed', null);
        const item = await untilAsked('the صورة الزيارة decision back for the new visit time', visitKey(earlier, probe.photo));
        const answer = await route('/decisions/act', { key: probe.key, action: 'approve', version: item.version });
        if (answer.ok !== true) throw new Error(`الصورة تمام on the new visit answered ${JSON.stringify(answer)}`);
        await untilTrusted('trustedUntil back once the new visit is approved', plus((await listingOf(probe.listing)).lastConfirmedAt, 30));
      },
    },
    {
      // Confirmed 31 days ago: the end date is in the past (lapsed). A rent holds 14 days. Papers no longer seen:
      // no end date at all (the property's trigger).
      name: 'trust-lapse',
      async run() {
        const old = new Date(Date.now() - 31 * DAY).toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { lastConfirmedAt: "${old}" }) { id } }`);
        const lapsed = await untilTrusted('trustedUntil = an old confirmation + 30 days', plus(old, 30));
        if (Date.parse(lapsed.trustedUntil) > Date.now()) throw new Error(`a 31-day-old confirmation still badges until ${lapsed.trustedUntil}`);

        const fresh = new Date().toISOString();
        await gql(`mutation { updateListing(id: "${probe.listing}", data: { lastConfirmedAt: "${fresh}", dealType: RENT }) { id } }`);
        await untilTrusted('trustedUntil = lastConfirmedAt + 14 days for a rent', plus(fresh, 14));

        await gql(`mutation { updateProperty(id: "${probe.property}", data: { papersCheckedAt: null }) { id } }`);
        await untilTrusted('no end date once the papers part is gone', null);
      },
    },
    {
      name: 'cleanup-trust',
      async run() {
        await removeProbes();
        const left = made.listings.length ? (await gql(`{ listings(filter: { id: { in: ${JSON.stringify(made.listings)} } }) { totalCount } }`)).listings.totalCount : 0;
        if (left) throw new Error('the probe listing is left after cleanup');
        if (made.keys.length && (await queueItem(probe.key))) throw new Error('the probe decision is left in the queue');
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs). After decisions (70), whose queue helpers it uses.
export const group = {
  name: 'trust',
  order: 75,
  steps: trustSteps,
  // The rule, the run and the triggers map to this group in scope-map.mjs (the realtor line and the decisions read
  // the rule too). The صورة الزيارة decision lives in crm/decisions.ts, whose row runs the decisions group.
  scope: [{ glob: 'packages/twenty-apps/alameen/src/decisions/gate.ts', why: 'approve needs update on the fields it writes' }],
};
