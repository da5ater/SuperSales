// Steps for WhatsApp consent (features/whatsapp.md): a person's consent day and how, ticked into the leads-only
// group and the broadcast list on the العميل tab, and the واتساب view on الناس listing members only. Probe people
// use phones +20109999007x; every probe name is unique per run and the last step soft-deletes them.
import { OURS, workspaceApi } from './api.mjs';

const FIELDS = 'id whatsappConsentAt whatsappConsentHow inLeadsGroup onBroadcastList';

export const whatsappSteps = ({ FRONT, SERVER, DEV, shot }) => {
  const run = Date.now();
  // A: consents on the page and joins both lists. B: on the broadcast list only (API). C: no list at all (API).
  const probes = { A: '70', B: '71', C: '72' };
  const name = (key) => ({ firstName: 'واتساب', lastName: `تجربة ${key} ${run}` });
  const ids = {};

  const { graphql, untilSaved, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const makePerson = async (key, data = {}) => {
    ids[key] = (await gql(`mutation($data: PersonCreateInput!) { createPerson(data: $data) { id } }`, {
      data: { name: name(key), phones: { primaryPhoneNumber: `10999900${probes[key]}`, primaryPhoneCountryCode: 'EG', primaryPhoneCallingCode: '+20' }, ...data },
    })).createPerson.id;
  };

  // Twenty mounts a field's editor on hover, so a click lands only after the pointer has rested on it.
  const recordField = (page, field) => page.locator(`[id^="fields-"][id$="-${field}"]`).first();
  const clickRecordField = async (page, field) => {
    const target = recordField(page, field);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
  };
  const openClientTab = async (page, key) => {
    await page.goto(`${FRONT}/object/person/${ids[key]}`);
    await page.getByText('Client', { exact: true }).filter({ visible: true }).first().click();
    await recordField(page, 'whatsappConsentAt').waitFor();
  };
  const expectRecordField = async (page, field, text) => {
    const shown = await recordField(page, field).innerText();
    if (!shown.includes(text)) throw new Error(`the field ${field} shows "${shown}" after a reload, expected ${text}`);
  };

  const row = (page, id) => page.locator(`[data-testid="row-id-${id}"]`);
  // Opens واتساب through the view picker of الناس and reloads it, so the rows come from the server.
  const openWhatsapp = async (page) => {
    await page.goto(`${FRONT}/objects/people`);
    await page.locator('[data-testid="top-bar-title"]').waitFor();
    await page.getByText(/^(All People|Buyers|Sellers|Agents|WhatsApp)/).filter({ visible: true }).first().click();
    await page.getByText('WhatsApp', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForURL(/viewId=/);
    await page.reload();
    await page.locator('[data-testid^="row-id-"]').or(page.getByText(/^Add your first|^No records matching/)).first().waitFor();
  };
  const expectListed = async (page, key, listed) => {
    if (listed) {
      try { await row(page, ids[key]).first().waitFor({ state: 'visible', timeout: 15000 }); }
      catch { throw new Error(`probe ${key} is not on واتساب after a reload`); }
    } else if (await row(page, ids[key]).count()) {
      throw new Error(`probe ${key} is on واتساب after a reload`);
    }
  };

  const removeProbes = async () => {
    const { people } = await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%تجربة%${run}`)} } } }) { edges { node { id } } } }`);
    const targets = people.edges.map((e) => e.node.id);
    if (!targets.length) return;
    await gql(`mutation { deletePeople(filter: { id: { in: ${JSON.stringify(targets)} } }) { id } }`);
    await removeEventsAbout(targets);
  };

  const steps = [
    {
      // A new person starts with no consent and on neither list; consent day, how, and both ticks set on the
      // العميل tab survive a reload and read back from the API.
      name: 'whatsapp-consent-fields',
      async run({ page }) {
        await makePerson('A');
        const fresh = (await gql(`{ people(filter: { id: { eq: "${ids.A}" } }) { edges { node { ${FIELDS} } } } }`)).people.edges[0].node;
        if (fresh.whatsappConsentAt !== null || fresh.whatsappConsentHow !== null || fresh.inLeadsGroup !== false || fresh.onBroadcastList !== false) {
          throw new Error(`a new person starts with ${JSON.stringify(fresh)}, expected no consent and on no list`);
        }
        await openClientTab(page, 'A');
        await clickRecordField(page, 'whatsappConsentHow');
        await page.getByRole('listbox').getByText('On a call', { exact: true }).click();
        await page.getByRole('listbox').waitFor({ state: 'hidden' });
        await clickRecordField(page, 'inLeadsGroup');
        await clickRecordField(page, 'onBroadcastList');
        await clickRecordField(page, 'whatsappConsentAt');
        // The picker opens on today's date, already typed into its input (mm/dd/yyyy), with no placeholder.
        const date = page.locator('input').filter({ visible: true }).and(page.locator('[value*="/"]')).first();
        await date.waitFor();
        await date.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('12/01/2026');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Escape');
        await untilSaved('people', ids.A, FIELDS,
          { whatsappConsentAt: '2026-12-01', whatsappConsentHow: 'CALL', inLeadsGroup: true, onBroadcastList: true });
        await page.reload();
        await page.getByText('Client', { exact: true }).filter({ visible: true }).first().click();
        await recordField(page, 'whatsappConsentHow').waitFor();
        await expectRecordField(page, 'whatsappConsentHow', 'On a call');
        await shot(page, 'whatsapp-consent-fields');
      },
    },
    {
      // واتساب lists everyone in the group or on the broadcast list (A both, B broadcast only), never C; A leaving
      // both lists leaves the view.
      name: 'whatsapp-members-view',
      async run({ page }) {
        await makePerson('B', { onBroadcastList: true });
        await makePerson('C');
        await openWhatsapp(page);
        await expectListed(page, 'A', true);
        await expectListed(page, 'B', true);
        await expectListed(page, 'C', false);
        await shot(page, 'whatsapp-members-view');
        await gql(`mutation { updatePerson(id: "${ids.A}", data: { inLeadsGroup: false, onBroadcastList: false }) { id } }`);
        await untilSaved('people', ids.A, FIELDS, { inLeadsGroup: false, onBroadcastList: false });
        await openWhatsapp(page);
        await expectListed(page, 'B', true);
        await expectListed(page, 'A', false);
      },
    },
    {
      name: 'cleanup-whatsapp',
      async run({ page }) {
        await page.goto(`${FRONT}/objects/people`);
        await removeProbes();
        const left = await gql(`{ people(filter: { name: { lastName: { like: ${JSON.stringify(`%${run}`)} } } }) { totalCount } }`);
        if (left.people.totalCount) throw new Error(`probes still live after cleanup: ${JSON.stringify(left)}`);
      },
    },
  ];
  steps.cleanup = removeProbes;
  return steps;
};

// Registers this module's steps with verify.mjs (groups.mjs).
export const group = { name: 'whatsapp', order: 220, steps: whatsappSteps };
