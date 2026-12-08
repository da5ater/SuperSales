import { describe, expect, it } from 'vitest';

import { plan, type Snapshot, type SnapshotObject, type Wanted } from 'src/make-it-ours/plan';
import { STANDARD } from 'src/make-it-ours/state';

const COMPANY = STANDARD.company.object;
const STANDARD_APP = 'standard-app';

const object = (universalIdentifier: string, props: Partial<SnapshotObject> = {}): SnapshotObject => ({
  id: `id-${universalIdentifier}`,
  universalIdentifier,
  applicationId: STANDARD_APP,
  isActive: true,
  labelSingular: 'Company',
  labelPlural: 'Companies',
  icon: 'IconBuildingSkyscraper',
  fields: [],
  ...props,
});
const field = (universalIdentifier: string, isActive = true, label = 'Label') => ({
  id: `id-${universalIdentifier}`,
  universalIdentifier,
  isActive,
  label,
});
const card = (fieldUid: string, applicationId = STANDARD_APP) => ({
  id: `card-${fieldUid}-${applicationId}`,
  applicationId,
  objectMetadataId: `id-${COMPANY}`,
  type: 'FIELD',
  fieldMetadataId: `id-${fieldUid}`,
});
const fieldsCard = (objectUid: string, applicationId = STANDARD_APP) => ({
  id: `fields-${objectUid}-${applicationId}`,
  applicationId,
  objectMetadataId: `id-${objectUid}`,
  type: 'FIELDS',
  fieldMetadataId: null,
});

const wanted: Wanted = {
  objects: [
    { object: 'opportunity', isActive: false },
    { object: COMPANY, labelSingular: 'مكتب', labelPlural: 'المكاتب' },
  ],
  fields: [
    { field: 'company.employees', isActive: false },
    { field: 'person.company', label: 'المكتب' },
  ],
  cards: { fields: ['company.opportunities', 'company.people'], fieldsCardsOf: [COMPANY] },
  menuRemovedObjects: [COMPANY, 'workflow', 'workflowRun'],
};

const item = (id: string, props: { type?: string; target?: string; folderId?: string; applicationId?: string } = {}) => ({
  id,
  type: props.type ?? 'OBJECT',
  applicationId: props.applicationId ?? STANDARD_APP,
  targetObjectMetadataId: props.target ? `id-${props.target}` : null,
  folderId: props.folderId ?? null,
});
// Kept: the app's own item, a Twenty page item, and a Twenty folder holding an item that stays.
const keptMenu = [
  item('ours', { target: COMPANY, applicationId: 'alameen' }),
  item('star-history', { type: 'PAGE_LAYOUT' }),
  item('mixed-folder', { type: 'FOLDER' }),
  item('mixed-person', { target: 'person', folderId: 'mixed-folder' }),
];

const companyFields = (employeesActive: boolean) => [
  field('company.employees', employeesActive),
  field('company.opportunities', false),
  field('company.people'),
];
// Cards another app put on the page (ours, the office tab) are never removed, nor Person's fields card.
const othersCards = [card('company.people', 'alameen'), fieldsCard(COMPANY, 'alameen'), fieldsCard('person')];

const fresh: Snapshot = {
  objects: [
    object('opportunity'),
    object(COMPANY, { labelSingular: 'مكتب', fields: companyFields(true) }),
    object('person', { fields: [field('person.company', true, 'Company')] }),
    object('workflow'),
    object('workflowRun'),
  ],
  widgets: [card('company.opportunities'), card('company.people'), fieldsCard(COMPANY), ...othersCards],
  menu: [
    item('companies', { target: COMPANY }),
    item('workflows', { type: 'FOLDER' }),
    item('workflow', { target: 'workflow', folderId: 'workflows' }),
    item('workflow-runs', { target: 'workflowRun', folderId: 'workflows' }),
    // In a folder that stays, the item alone goes.
    item('mixed-workflow', { target: 'workflow', folderId: 'mixed-folder' }),
    ...keptMenu,
  ],
};

const converged: Snapshot = {
  objects: [
    object('opportunity', { isActive: false }),
    object(COMPANY, { labelSingular: 'مكتب', labelPlural: 'المكاتب', fields: companyFields(false) }),
    object('person', { fields: [field('person.company', true, 'المكتب')] }),
    object('workflow'),
    object('workflowRun'),
  ],
  widgets: othersCards,
  menu: keptMenu,
};

describe('make-it-ours plan', () => {
  it("writes only what differs, objects first, and only on Twenty's own cards and menu", () => {
    expect(plan(fresh, wanted)).toEqual([
      { kind: 'object', id: 'id-opportunity', update: { isActive: false } },
      { kind: 'object', id: `id-${COMPANY}`, update: { labelPlural: 'المكاتب' } },
      { kind: 'field', id: 'id-company.employees', update: { isActive: false } },
      { kind: 'field', id: 'id-person.company', update: { label: 'المكتب' } },
      { kind: 'removeCard', id: `card-company.opportunities-${STANDARD_APP}` },
      { kind: 'removeCard', id: `card-company.people-${STANDARD_APP}` },
      { kind: 'removeCard', id: `fields-${COMPANY}-${STANDARD_APP}` },
      { kind: 'removeMenuItem', id: 'companies' },
      // The folder goes with its items, so they are not removed one by one.
      { kind: 'removeMenuItem', id: 'workflows' },
      { kind: 'removeMenuItem', id: 'mixed-workflow' },
    ]);
  });

  it('writes nothing on a workspace already in the wanted state', () => {
    expect(plan(converged, wanted)).toEqual([]);
  });

  it('skips a target the workspace does not have', () => {
    expect(plan({ objects: [object(COMPANY, { labelSingular: 'مكتب', labelPlural: 'المكاتب' })], widgets: [], menu: [] }, wanted)).toEqual([]);
  });
});
