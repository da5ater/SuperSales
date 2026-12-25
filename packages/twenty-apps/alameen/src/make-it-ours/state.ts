// What "ours" means for Twenty's own metadata in a workspace with this app: the end state the
// make-it-ours post-install function converges every workspace to. A manifest cannot change another
// app's objects, fields, menu items or widgets, so the function does it through the metadata API.
//
// No imports: the SDK build replaces twenty-sdk/define with an empty stub inside logic functions, and
// alameen/dev/app.sh --check imports this file with plain node. So Twenty's universal identifiers are
// written out here; src/make-it-ours/__tests__/state.spec.ts checks each against the SDK's STANDARD_OBJECT.
export const STANDARD = {
  company: {
    object: '20202020-b374-4779-a561-80086cb2e17f',
    fields: {
      name: '20202020-4d99-4e2e-a84c-4a27837b1ece',
      domainName: '20202020-0c28-43d8-8ba5-3659924d3489',
      address: '20202020-c5ce-4adc-b7b6-9c0979fc55e7',
      employees: '20202020-8965-464a-8a75-74bafc152a0b',
      linkedinLink: '20202020-ebeb-4beb-b9ad-6848036fb451',
      xLink: '20202020-6f64-4fd9-9580-9c1991c7d8c3',
      annualRecurringRevenue: '20202020-602a-495c-9776-f5d5b11d227b',
      idealCustomerProfile: '20202020-ba6b-438a-8213-2c5ba28d76a2',
      accountOwner: '20202020-95b8-4e10-9881-edb5d4765f9d',
      opportunities: '20202020-add3-4658-8e23-d70dccb6d0ec',
      people: '20202020-3213-4ddf-9494-6422bcff8d7c',
    },
  },
  person: {
    object: '20202020-e674-48e5-a542-72570eee7213',
    fields: {
      name: '20202020-3875-44d5-8c33-a6239011cab8',
      company: '20202020-e2f3-448e-b34c-2d625f0025fd',
      pointOfContactForOpportunities: '20202020-911b-4a7d-b67b-918aa9a5b33a',
    },
  },
  opportunity: { object: '20202020-9549-49dd-b2b2-883999db8938', fields: {} },
  workspaceMember: {
    object: '20202020-3319-4234-a34c-82d5c0e881a6',
    fields: { ownedOpportunities: '20202020-9e4d-4b3a-8c1f-6d7e8f9a0b1c' },
  },
  task: {
    object: '20202020-1ba1-48ba-bc83-ef7e5990ed10',
    fields: {
      title: '20202020-b386-4cb7-aa5a-08d4a4d92680',
      dueAt: '20202020-fd99-40da-951b-4cb9a352fce3',
      assignee: '20202020-065a-4f42-a906-e20422c1753f',
      status: '20202020-70bc-48f9-89c5-6aa730b151e0',
    },
  },
  note: { object: '20202020-0b00-45cd-b6f6-6cd806fc6804', fields: {} },
  dashboard: { object: '20202020-3840-4b6d-9425-0c5188b05ca8', fields: {} },
  workflow: { object: '20202020-62be-406c-b9ca-8caa50d51392', fields: {} },
  workflowRun: { object: '20202020-4e28-4e95-a9d7-6c00874f843c', fields: {} },
  workflowVersion: { object: '20202020-d65d-4ab9-9344-d77bfb376a3d', fields: {} },
} as const;

export type ObjectState = {
  object: string;
  isActive?: boolean;
  labelSingular?: string;
  labelPlural?: string;
  icon?: string;
};
export type FieldState = { field: string; isActive?: boolean; label?: string };

// Opportunity is off (its rows stay); Company is shown as Offices; the menu labels of People and Tasks are Arabic.
export const OBJECTS: ObjectState[] = [
  { object: STANDARD.opportunity.object, isActive: false },
  { object: STANDARD.company.object, labelSingular: 'مكتب', labelPlural: 'المكاتب', icon: 'IconBuildingStore' },
  { object: STANDARD.person.object, labelSingular: 'شخص', labelPlural: 'الناس' },
  { object: STANDARD.task.object, labelSingular: 'مهمة', labelPlural: 'المهام' },
];

const C = STANDARD.company.fields;

// Company's sales fields are off, so an office shows only its name, its agents and our fields. The
// relation fields into Opportunity are off with it. accountOwner stays active: Twenty refuses any update
// of its other side, workspaceMember.accountOwnerForCompanies, a non-nullable relation with a null default
// ("Default value cannot be null for non-nullable fields"); the same holds for workspaceMember.ownedOpportunities.
export const FIELDS: FieldState[] = [
  ...[C.domainName, C.address, C.employees, C.linkedinLink, C.xLink, C.annualRecurringRevenue, C.idealCustomerProfile].map(
    (field) => ({ field, isActive: false }),
  ),
  { field: C.opportunities, isActive: false },
  { field: STANDARD.person.fields.pointOfContactForOpportunities, isActive: false },
  { field: C.name, label: 'الاسم' },
  { field: C.people, label: 'أشخاص مرتبطون بالمكتب' },
  { field: STANDARD.person.fields.company, label: 'المكتب' },
  // The columns of the Tasks views.
  { field: STANDARD.task.fields.title, label: 'المهمة' },
  { field: STANDARD.task.fields.dueAt, label: 'الميعاد' },
  { field: STANDARD.task.fields.assignee, label: 'المسؤول' },
  { field: STANDARD.task.fields.status, label: 'الحالة' },
];

const P = STANDARD.person.fields;

// Cards on Twenty's own record pages to remove, by the field a card shows. Twenty still draws the card of
// an inactive field, empty, so the Opportunity cards go. On Company the app's own office tab replaces
// Twenty's Home tab: its People card goes, and so does its fields card (fieldsCardsOf), which would show
// Account Owner. Twenty hides a tab left without cards.
export const RECORD_PAGE_CARDS: { fields: string[]; fieldsCardsOf: string[] } = {
  fields: [C.opportunities, P.pointOfContactForOpportunities, C.people],
  fieldsCardsOf: [STANDARD.company.object],
};

// Twenty's own workspace menu items that go, by the object each opens, and Twenty's folders whose items
// all go (the Workflows folder). The app's menu items (src/navigation-menu-items) replace the ones kept:
// People, Tasks and Dashboards. A person's own favourites are never touched.
export const MENU_REMOVED_OBJECTS: string[] = [
  STANDARD.company.object,
  STANDARD.person.object,
  STANDARD.opportunity.object,
  STANDARD.task.object,
  STANDARD.note.object,
  STANDARD.dashboard.object,
  STANDARD.workflow.object,
  STANDARD.workflowRun.object,
  STANDARD.workflowVersion.object,
];
