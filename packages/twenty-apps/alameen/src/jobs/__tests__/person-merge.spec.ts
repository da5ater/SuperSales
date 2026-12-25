import { describe, expect, it } from 'vitest';

import { isEmpty, planMerges, type PersonIn, same } from 'src/jobs/person-merge';

const phones = (primary: string | null, ...additional: string[]) => ({
  primaryPhoneNumber: primary,
  primaryPhoneCallingCode: primary ? '+20' : null,
  primaryPhoneCountryCode: primary ? 'EG' : null,
  additionalPhones: additional.map((number) => ({ number, callingCode: '+20', countryCode: 'EG' })),
});
const person = (id: string, createdAt: string, over: Partial<PersonIn> = {}): PersonIn => ({
  id,
  createdAt,
  updatedAt: createdAt,
  phones: phones('1099990071'),
  emails: { primaryEmail: null, additionalEmails: null },
  fields: {},
  ...over,
});
const shuffle = <T>(items: readonly T[], seed: number) =>
  [...items].map((item, i) => ({ item, k: (i * 7919 + seed * 104729) % 1009 })).sort((a, b) => a.k - b.k).map((x) => x.item);

describe('planMerges', () => {
  it('clusters transitively: A~B on one phone, B~C on another', () => {
    const { plans } = planMerges([
      person('a', '2026-01-01T00:00:00Z', { phones: phones('1099990071') }),
      person('b', '2026-02-01T00:00:00Z', { phones: phones('01099990071', '1099990072') }),
      person('c', '2026-03-01T00:00:00Z', { phones: phones('+201099990072') }),
      person('d', '2026-03-01T00:00:00Z', { phones: phones('1099990073') }),
    ]);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ keeperId: 'a', duplicateIds: ['b', 'c'], keys: ['+201099990071', '+201099990072'] });
  });

  it('keeps the oldest, ties by smallest id, whatever the input order', () => {
    const people = [
      person('c', '2026-01-01T00:00:00Z'),
      person('b', '2026-01-01T00:00:00Z'),
      person('z', '2026-05-01T00:00:00Z'),
      person('y', '2026-04-01T00:00:00Z'),
    ];
    const first = planMerges(people);
    expect(first.plans[0]).toMatchObject({ keeperId: 'b', duplicateIds: ['c', 'y', 'z'] });
    for (const seed of [1, 2, 3, 4, 5]) expect(planMerges(shuffle(people, seed))).toEqual(first);
  });

  it('keeps the same keeper when a newer person joins the cluster', () => {
    const before = planMerges([person('k', '2026-01-01T00:00:00Z'), person('d', '2026-02-01T00:00:00Z')]);
    const after = planMerges([person('k', '2026-01-01T00:00:00Z'), person('d', '2026-02-01T00:00:00Z'), person('n', '2026-06-01T00:00:00Z')]);
    expect(after.plans[0].keeperId).toBe(before.plans[0].keeperId);
  });

  it('never merges a cluster over the cap, and reports it', () => {
    const people = Array.from({ length: 6 }, (_, i) => person(`p${i}`, `2026-01-0${i + 1}T00:00:00Z`));
    const { plans, skipped } = planMerges(people, { maxCluster: 5 });
    expect(plans).toEqual([]);
    expect(skipped).toEqual([{ ids: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'], keys: ['+201099990071'], reason: 'too-big' }]);
    expect(planMerges(people.slice(0, 5), { maxCluster: 5 }).plans).toHaveLength(1);
  });

  it('never merges on a phone with no key', () => {
    const junk = { ...phones(null), primaryPhoneNumber: '123', primaryPhoneCallingCode: '+20' };
    expect(planMerges([person('a', '2026-01-01T00:00:00Z', { phones: junk }), person('b', '2026-02-01T00:00:00Z', { phones: junk })]).plans).toEqual([]);
    expect(planMerges([person('a', '2026-01-01T00:00:00Z', { phones: null }), person('b', '2026-02-01T00:00:00Z', { phones: null })]).plans).toEqual([]);
  });

  it('fills an empty keeper value from the oldest duplicate that has one, and reports every other difference', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { fields: { city: '', jobTitle: 'مهندس', name: { firstName: '', lastName: '' } } }),
      person('d1', '2026-02-01T00:00:00Z', { fields: { city: null, jobTitle: 'مهندس', name: { firstName: 'هالة', lastName: '' } } }),
      person('d2', '2026-03-01T00:00:00Z', { fields: { city: 'دسوق', jobTitle: 'محاسب', name: { firstName: 'Hala', lastName: '' } } }),
      person('d3', '2026-04-01T00:00:00Z', { fields: { city: 'طنطا', jobTitle: '' } }),
    ]);
    expect(plans[0].patch).toEqual({ city: 'دسوق', name: { firstName: 'هالة', lastName: '' } });
    expect(plans[0].conflicts).toEqual([
      { field: 'city', keeperValue: 'دسوق', fromId: 'd3', value: 'طنطا' },
      { field: 'jobTitle', keeperValue: 'مهندس', fromId: 'd2', value: 'محاسب' },
      { field: 'name', keeperValue: { firstName: 'هالة', lastName: '' }, fromId: 'd2', value: { firstName: 'Hala', lastName: '' } },
    ]);
  });

  it("reads '' / null / [] as the same empty value, and composites deep", () => {
    expect(isEmpty('')).toBe(true);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty({ amountMicros: null, currencyCode: 'EGP' })).toBe(true);
    expect(isEmpty({ markdown: '', blocknote: '[]' })).toBe(true);
    expect(same({ amountMicros: '1000000', currencyCode: 'EGP' }, { amountMicros: 1_000_000, currencyCode: 'EGP' })).toBe(true);
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { fields: { city: '', tags: [], price: { amountMicros: null, currencyCode: 'EGP' } } }),
      person('d', '2026-02-01T00:00:00Z', { fields: { city: null, tags: null, price: { amountMicros: null, currencyCode: 'USD' } } }),
    ]);
    expect(plans[0]).toMatchObject({ patch: {}, conflicts: [] });
  });

  it('unions lists, multi-selects and links, the keeper first', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', {
        fields: { areas: ['DESOUK'], site: { primaryLinkUrl: 'https://a.example', primaryLinkLabel: '', secondaryLinks: null } },
      }),
      person('d', '2026-02-01T00:00:00Z', {
        fields: {
          areas: ['FUWWAH', 'DESOUK'],
          site: { primaryLinkUrl: 'https://b.example', primaryLinkLabel: '', secondaryLinks: [{ url: 'https://A.example/', label: '' }] },
        },
      }),
    ]);
    expect(plans[0].patch).toEqual({
      areas: ['DESOUK', 'FUWWAH'],
      site: { primaryLinkUrl: 'https://a.example', primaryLinkLabel: '', secondaryLinks: [{ url: 'https://b.example', label: '' }] },
    });
    expect(plans[0].conflicts).toEqual([]);
  });

  it('adds the duplicates’ phones to the keeper by key, keeping the keeper’s primary', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { phones: phones('1099990071') }),
      person('d', '2026-02-01T00:00:00Z', { phones: phones('01099990071', '1099990072', '+20 10 9999 0072') }),
    ]);
    expect(plans[0].patch.phones).toEqual({
      primaryPhoneNumber: '1099990071',
      primaryPhoneCountryCode: 'EG',
      primaryPhoneCallingCode: '+20',
      additionalPhones: [{ number: '1099990072', countryCode: 'EG', callingCode: '+20' }],
    });
  });

  it('gives a keeper with no primary phone the oldest duplicate’s', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { phones: phones(null, '1099990071') }),
      person('d', '2026-02-01T00:00:00Z', { phones: phones('1099990071') }),
    ]);
    // Both are one key: the keeper's own additional phone becomes its primary.
    expect(plans[0].patch.phones).toMatchObject({ primaryPhoneNumber: '1099990071', additionalPhones: [] });
  });

  it('unions emails case-insensitively into additionalEmails only, never into the unique primary', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { emails: { primaryEmail: '', additionalEmails: ['A@x.example'] } }),
      person('d', '2026-02-01T00:00:00Z', { emails: { primaryEmail: 'd@x.example', additionalEmails: ['a@x.example'] } }),
    ]);
    expect(plans[0].patch.emails).toEqual({ primaryEmail: '', additionalEmails: ['A@x.example', 'd@x.example'] });
    const kept = planMerges([
      person('k', '2026-01-01T00:00:00Z', { emails: { primaryEmail: 'k@x.example', additionalEmails: null } }),
      person('d', '2026-02-01T00:00:00Z', { emails: { primaryEmail: 'K@x.example', additionalEmails: null } }),
    ]);
    expect(kept.plans[0].patch).toEqual({});
  });

  it('neither copies nor reports the fields the jobs compute', () => {
    const { plans } = planMerges(
      [
        person('k', '2026-01-01T00:00:00Z', { fields: { brokerLikelihood: 'LOW', postsSeen: null } }),
        person('d', '2026-02-01T00:00:00Z', { fields: { brokerLikelihood: 'HIGH', postsSeen: 4 } }),
      ],
      { skip: new Set(['brokerLikelihood', 'postsSeen']) },
    );
    expect(plans[0]).toMatchObject({ patch: {}, conflicts: [] });
  });

  it('gives the keeper BROKER when either record says so, and notes the value it replaced', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { fields: { brokerStatus: 'NOT_BROKER' } }),
      person('d', '2026-02-01T00:00:00Z', { fields: { brokerStatus: 'BROKER' } }),
    ]);
    expect(plans[0].patch).toEqual({ brokerStatus: 'BROKER' });
    expect(plans[0].conflicts).toEqual([{ field: 'brokerStatus', keeperValue: 'BROKER', fromId: 'd', value: 'NOT_BROKER', replaced: true }]);
    const kept = planMerges([
      person('k', '2026-01-01T00:00:00Z', { fields: { brokerStatus: 'BROKER' } }),
      person('d', '2026-02-01T00:00:00Z', { fields: { brokerStatus: 'OUR_REALTOR' } }),
    ]);
    expect(kept.plans[0].patch).toEqual({});
    expect(kept.plans[0].conflicts).toEqual([{ field: 'brokerStatus', keeperValue: 'BROKER', fromId: 'd', value: 'OUR_REALTOR' }]);
  });

  it('carries a withdrawal without assembling permission from different records', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', { fields: { whatsappConsentAt: '2026-01-01' } }),
      person('d', '2026-02-01T00:00:00Z', { fields: { whatsappConsentHow: 'CALL', whatsappConsentScope: 'SIMILAR_LISTINGS', whatsappWithdrawnAt: '2026-02-02' } }),
    ]);
    expect(plans[0].patch).toEqual({ whatsappWithdrawnAt: '2026-02-02' });
    expect(plans[0].notCopied).toEqual([{ fromId: 'd', field: 'whatsappConsentHow' }, { fromId: 'd', field: 'whatsappConsentScope' }]);
  });

  it('ORs booleans: false is empty, true wins, never a conflict', () => {
    const kinds = { inLeadsGroup: 'BOOLEAN', onBroadcastList: 'BOOLEAN' } as const;
    const { plans } = planMerges(
      [
        person('k', '2026-01-01T00:00:00Z', { fields: { inLeadsGroup: false, onBroadcastList: true } }),
        person('d', '2026-02-01T00:00:00Z', { fields: { inLeadsGroup: true, onBroadcastList: false } }),
      ],
      { kinds },
    );
    expect(plans[0]).toMatchObject({ patch: { inLeadsGroup: true }, conflicts: [] });
  });

  it('fills a person link from the duplicate, never pointing the keeper at itself except where allowed', () => {
    const kinds = { referredById: 'PERSON_LINK', sellFirstLeadId: 'PERSON_LINK_SELF' } as const;
    const fill = planMerges(
      [
        person('k', '2026-01-01T00:00:00Z', { fields: { referredById: 'd', sellFirstLeadId: null } }),
        person('d', '2026-02-01T00:00:00Z', { fields: { referredById: 'x', sellFirstLeadId: 'd' } }),
      ],
      { kinds },
    );
    // k's referredBy was d (itself, once merged): it takes d's referrer. d's sellFirstLead was d: k's own.
    expect(fill.plans[0].patch).toEqual({ referredById: 'x', sellFirstLeadId: 'k' });
    const loop = planMerges(
      [person('k', '2026-01-01T00:00:00Z', { fields: { referredById: null } }), person('d', '2026-02-01T00:00:00Z', { fields: { referredById: 'k' } })],
      { kinds },
    );
    expect(loop.plans[0]).toMatchObject({ patch: {}, conflicts: [] });
    const differ = planMerges(
      [person('k', '2026-01-01T00:00:00Z', { fields: { referredById: 'x' } }), person('d', '2026-02-01T00:00:00Z', { fields: { referredById: 'y' } })],
      { kinds },
    );
    expect(differ.plans[0].conflicts).toEqual([{ field: 'referredById', keeperValue: 'x', fromId: 'd', value: 'y' }]);
  });

  it('unions any other phones or emails field like the main ones', () => {
    const { plans } = planMerges([
      person('k', '2026-01-01T00:00:00Z', {
        fields: { workPhones: phones('1099990081'), otherEmails: { primaryEmail: 'k@x.example', additionalEmails: null } },
      }),
      person('d', '2026-02-01T00:00:00Z', {
        fields: { workPhones: phones('1099990082'), otherEmails: { primaryEmail: 'd@x.example', additionalEmails: null } },
      }),
    ]);
    expect(plans[0].patch.workPhones).toMatchObject({ primaryPhoneNumber: '1099990081', additionalPhones: [{ number: '1099990082' }] });
    expect(plans[0].patch.otherEmails).toEqual({ primaryEmail: 'k@x.example', additionalEmails: ['d@x.example'] });
    expect(plans[0].conflicts).toEqual([]);
  });

  it('lists a value it cannot copy instead of dropping it', () => {
    const { plans } = planMerges(
      [
        person('k', '2026-01-01T00:00:00Z', { fields: { avatarFile: [] } }),
        person('d', '2026-02-01T00:00:00Z', { fields: { avatarFile: [{ fileId: 'f', label: 'me.jpg' }] } }),
      ],
      { kinds: { avatarFile: 'NOTE_ONLY' } },
    );
    expect(plans[0]).toMatchObject({ patch: {}, notCopied: [{ fromId: 'd', field: 'avatarFile' }] });
  });

  it('plans nothing a second time once the duplicates are gone', () => {
    const first = planMerges([person('k', '2026-01-01T00:00:00Z', { fields: { city: '' } }), person('d', '2026-02-01T00:00:00Z', { fields: { city: 'دسوق' } })]);
    expect(first.plans).toHaveLength(1);
    expect(planMerges([person('k', '2026-01-01T00:00:00Z', { fields: { city: 'دسوق' } })]).plans).toEqual([]);
  });
});
