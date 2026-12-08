import { describe, expect, it } from 'vitest';

import { planMetadata, type SnapshotObject } from 'src/make-it-ours/plan';

const object = (universalIdentifier: string, props: Partial<SnapshotObject> = {}): SnapshotObject => ({
  id: `id-${universalIdentifier}`,
  universalIdentifier,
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

const wanted = {
  objects: [
    { object: 'opportunity', isActive: false },
    { object: 'company', labelSingular: 'مكتب', labelPlural: 'المكاتب' },
  ],
  fields: [
    { field: 'company.employees', isActive: false },
    { field: 'person.company', label: 'المكتب' },
  ],
};

describe('planMetadata', () => {
  it('writes only the properties that differ, objects before fields', () => {
    const snapshot = [
      object('opportunity'),
      object('company', { labelSingular: 'مكتب', fields: [field('company.employees')] }),
      object('person', { fields: [field('person.company', true, 'Company')] }),
    ];

    expect(planMetadata(snapshot, wanted)).toEqual([
      { kind: 'object', id: 'id-opportunity', update: { isActive: false } },
      { kind: 'object', id: 'id-company', update: { labelPlural: 'المكاتب' } },
      { kind: 'field', id: 'id-company.employees', update: { isActive: false } },
      { kind: 'field', id: 'id-person.company', update: { label: 'المكتب' } },
    ]);
  });

  it('writes nothing on a workspace already in the wanted state', () => {
    const snapshot = [
      object('opportunity', { isActive: false }),
      object('company', { labelSingular: 'مكتب', labelPlural: 'المكاتب', fields: [field('company.employees', false)] }),
      object('person', { fields: [field('person.company', true, 'المكتب')] }),
    ];

    expect(planMetadata(snapshot, wanted)).toEqual([]);
  });

  it('skips a target the workspace does not have', () => {
    expect(planMetadata([object('company', { labelSingular: 'مكتب', labelPlural: 'المكاتب' })], wanted)).toEqual([]);
  });
});
