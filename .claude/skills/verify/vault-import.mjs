// Steps for the vault import (#52, features/vault-import.md): the dry run on the fake vault writes nothing,
// --apply creates its offices, people, calls (with a note) and deals, and a rerun creates nothing, even after an
// imported office was deleted. The fake vault's rows have fixed ids, so every step starts and ends by destroying
// them in any state: a run left behind by a failed pass would otherwise make the next run's apply a no-op.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { OURS, workspaceApi } from './api.mjs';

const ANY_STATE = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';
// Children first: a note target points at its note and call, a call and a deal at their people.
const OBJECTS = [['noteTargets', 'NoteTargets'], ['notes', 'Notes'], ['deals', 'Deals'], ['calls', 'Calls'], ['people', 'People'], ['companies', 'Companies']];

export const vaultImportSteps = ({ FRONT, SERVER, DEV }) => {
  const { graphql, removeEventsAbout } = workspaceApi({ SERVER, DEV });
  const gql = (query, variables) => graphql(OURS, query, variables);
  const VAULT = join(DEV, 'fixtures/vault');
  // Its own import ledger, so the fake vault's ids never sit in the workspace's real one.
  const LEDGER = join(DEV, '.run', 'verify-vault-import-ledger.json');
  const importVault = (...flags) => execFileSync(process.execPath, [join(DEV, 'import-vault.mjs'), VAULT, ...flags],
    { encoding: 'utf8', env: { ...process.env, ALAMEEN_IMPORT_LEDGER: LEDGER } });

  // The ids the importer gives the fake vault, from its own planner (nothing in the workspace known).
  let plan;
  const planned = async () => {
    if (plan) return plan;
    const { planImport } = await import(join(DEV, 'vault-import.mjs'));
    const notes = (folder) => readdirSync(join(VAULT, folder)).filter((name) => name.endsWith('.md'))
      .map((name) => ({ path: `${folder}/${name}`, text: readFileSync(join(VAULT, folder, name), 'utf8') }));
    plan = planImport({
      brokersCsv: readFileSync(join(VAULT, 'Research/fb-data/2026-11-27 brokers.csv'), 'utf8'),
      calls: notes('07 Calls'),
      deals: notes('05 Deals'),
      existing: { officeIdByPhone: new Map(), personIdByPhone: new Map() },
    });
    return plan;
  };
  const idsOf = async (plural) => (await planned())[plural].map((row) => row.id);
  const inAnyState = async (plural) => {
    const ids = await idsOf(plural);
    const data = await gql(`query($ids: [UUID!]) { ${plural}(first: 200, filter: { id: { in: $ids }, ${ANY_STATE} }) { edges { node { id deletedAt } } } }`, { ids });
    return data[plural].edges.map((edge) => edge.node);
  };
  const destroyAll = async () => {
    const all = [];
    for (const [plural, mutation] of OBJECTS) {
      const ids = await idsOf(plural);
      all.push(...ids);
      // Twenty destroys only a row already in the trash.
      await gql(`mutation($ids: [UUID!]) { delete${mutation}(filter: { id: { in: $ids } }) { id } }`, { ids });
      await gql(`mutation($ids: [UUID!]) { destroy${mutation}(filter: { id: { in: $ids }, ${ANY_STATE} }) { id } }`, { ids });
    }
    await removeEventsAbout(all);
    rmSync(LEDGER, { force: true });
  };
  const expectOutput = (output, lines) => {
    for (const line of lines) if (!output.includes(line)) throw new Error(`the importer did not print "${line}". It printed:\n${output}`);
  };
  const rowFor = async (plural, test) => (await planned())[plural].find(test);

  const steps = [
    {
      // The dry run lists every row and every problem, and leaves the workspace as it was.
      name: 'vault-import-plan',
      async run() {
        await destroyAll();
        // The fake vault's phones (+20109999003x offices, 4x people) must belong to no other record, whatever ran
        // before: a held phone links instead of adding, and the counts below would be someone else's.
        const fixturePhones = ['1099990030', '1099990031', '1099990032', '1099990033', '1099990040', '1099990041', '1099990042', '1099990043'];
        for (const plural of ['companies', 'people']) {
          const { [plural]: held } = await gql(`query($phones: [String!]) { ${plural}(filter: { phones: { primaryPhoneNumber: { in: $phones } }, ${ANY_STATE} }) {
            edges { node { id phones { primaryPhoneNumber } } } } }`, { phones: fixturePhones });
          const others = held.edges.map(({ node }) => `${node.phones.primaryPhoneNumber} (${node.id})`);
          if (others.length) throw new Error(`${plural} outside the fake vault hold its phones: ${others.join(', ')}. Another step or the seed uses +20109999003x/4x; keep that range for vault-import`);
        }
        const output = importVault();
        expectOutput(output, ['4 offices', '4 people', '2 calls', '2 deals', '+ مكتب النور (عينة)', 'bad phone "12345"',
          'unknown brokers.csv: المنطقة', 'no usable date', 'dry run: nothing written']);
        for (const [plural] of OBJECTS) {
          const found = await inAnyState(plural);
          if (found.length) throw new Error(`the dry run wrote ${found.length} ${plural}`);
        }
      },
    },
    {
      // --apply creates the rows with what the vault said, and their pages show them.
      name: 'vault-import-apply',
      async run({ page }) {
        expectOutput(importVault('--apply'), ['created 4 offices', 'created 4 people', 'created 2 calls', 'created 2 deals', 'created 1 notes', 'created 1 note targets']);
        const office = await rowFor('companies', (row) => row.name === 'مكتب النور (عينة)');
        const { company } = await gql(`query($id: UUID!) { company(filter: { id: { eq: $id } }) { name officeType phones { primaryPhoneNumber primaryPhoneCallingCode } } }`, { id: office.id });
        if (company?.phones?.primaryPhoneNumber !== '1099990030' || company.phones.primaryPhoneCallingCode !== '+20' || company.officeType !== 'OFFICE') {
          throw new Error(`the imported office reads ${JSON.stringify(company)}`);
        }

        const callId = (await rowFor('calls', (row) => row.name === 'مهتم بشقة في الحي الشرقي (عينة)')).id;
        const { call } = await gql(`query($id: UUID!) { call(filter: { id: { eq: $id } }) { name calledAt channel outcome emotion objections person { name { firstName lastName } phones { primaryPhoneNumber } } } }`, { id: callId });
        const wantCall = { channel: 'WHATSAPP', outcome: 'INTERESTED', emotion: 'EXCITED' };
        if (!call || Object.entries(wantCall).some(([field, value]) => call[field] !== value) || !call.calledAt?.startsWith('2026-12-10')
          || !['REFUSED_FEE', 'LOW_BUDGET'].every((objection) => call.objections?.includes(objection)) || call.person?.phones?.primaryPhoneNumber !== '1099990040') {
          throw new Error(`the imported call reads ${JSON.stringify(call)}`);
        }
        const { noteTargets } = await gql(`query($id: UUID!) { noteTargets(filter: { targetCallId: { eq: $id } }) { edges { node { note { title bodyV2 { markdown } } } } } }`, { id: callId });
        const note = noteTargets.edges[0]?.node.note;
        if (!note?.bodyV2?.markdown?.includes('الخميس')) throw new Error(`the call's note reads ${JSON.stringify(noteTargets.edges)}`);

        const dealId = (await rowFor('deals', (row) => row.name === 'شقة الحي الشرقي (عينة)')).id;
        const { deal } = await gql(`query($id: UUID!) { deal(filter: { id: { eq: $id } }) { stage dealType notes soldPrice { amountMicros currencyCode } askingPrice { amountMicros }
          buyer { phones { primaryPhoneNumber } } seller { phones { primaryPhoneNumber } } } }`, { id: dealId });
        if (deal?.stage !== 'CONTRACT_SIGNED' || deal.dealType !== 'SALE' || Number(deal.soldPrice?.amountMicros) !== 2_400_000e6 || deal.soldPrice.currencyCode !== 'EGP'
          || Number(deal.askingPrice?.amountMicros) !== 2_500_000e6 || deal.buyer?.phones?.primaryPhoneNumber !== '1099990040'
          || deal.seller?.phones?.primaryPhoneNumber !== '1099990043' || !deal.notes?.includes('العربون')) {
          throw new Error(`the imported deal reads ${JSON.stringify(deal)}`);
        }

        // Each imported record opens on its own page, its name shown.
        for (const [path, name] of [[`company/${office.id}`, 'مكتب النور (عينة)'], [`call/${callId}`, 'مهتم بشقة في الحي الشرقي (عينة)'], [`deal/${dealId}`, 'شقة الحي الشرقي (عينة)']]) {
          await page.goto(`${FRONT}/object/${path}`);
          try { await page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 }); }
          catch { throw new Error(`/object/${path} does not show ${name}`); }
        }
      },
    },
    {
      // A rerun plans and creates nothing; an imported office someone deleted, or destroyed for good (as Twenty's
      // trash cleanup does after 14 days), is not brought back.
      name: 'vault-import-rerun',
      async run() {
        expectOutput(importVault(), ['  0 offices\n', '  0 people', '0 calls (2 already imported)', '0 deals (2 already imported)', 'already in the workspace (1099990030)']);
        expectOutput(importVault('--apply'), ['nothing to import']);
        const trashed = await rowFor('companies', (row) => row.name === 'مكتب الأمل (عينة)');
        await gql(`mutation($id: UUID!) { deleteCompany(id: $id) { id } }`, { id: trashed.id });
        const destroyed = await rowFor('calls', (row) => row.name === 'مهتم بشقة في الحي الشرقي (عينة)');
        const destroyedTargets = (await planned()).noteTargets.filter((row) => row.targetCallId === destroyed.id).map((row) => row.id);
        await gql(`mutation($ids: [UUID!]) { deleteNoteTargets(filter: { id: { in: $ids } }) { id } }`, { ids: destroyedTargets });
        await gql(`mutation($ids: [UUID!]) { destroyNoteTargets(filter: { id: { in: $ids }, ${ANY_STATE} }) { id } }`, { ids: destroyedTargets });
        await gql(`mutation($id: UUID!) { deleteCall(id: $id) { id } }`, { id: destroyed.id });
        await gql(`mutation($id: UUID!) { destroyCall(id: $id) { id } }`, { id: destroyed.id });
        expectOutput(importVault('--apply'), ['nothing to import']);
        const office = (await inAnyState('companies')).find((row) => row.id === trashed.id);
        if (!office?.deletedAt) throw new Error(`the deleted office came back: ${JSON.stringify(office)}`);
        if ((await inAnyState('calls')).some((row) => row.id === destroyed.id)) throw new Error('the destroyed call came back');
        if ((await inAnyState('noteTargets')).length) throw new Error("the destroyed call's note link came back");
      },
    },
    {
      name: 'cleanup-vault-import',
      async run() {
        await destroyAll();
        for (const [plural] of OBJECTS) if ((await inAnyState(plural)).length) throw new Error(`${plural} of the fake vault are still there after cleanup`);
      },
    },
  ];
  steps.cleanup = destroyAll;
  return steps;
};

export const group = {
  name: 'vault-import',
  order: 240,
  steps: vaultImportSteps,
  scope: [
    { glob: 'alameen/dev/{vault-import,import-vault,vault-import.test}.mjs', why: 'the importer, its planner and their unit tests' },
    { glob: 'alameen/dev/fixtures/vault/**', why: 'the fake vault its steps import' },
  ],
};
