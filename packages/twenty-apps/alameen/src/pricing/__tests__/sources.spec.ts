import { describe, expect, it, vi } from 'vitest';

import { DEAL, GROUP_POST, LISTING, POST, SIGHTING } from 'src/ids';
import { egpMoney } from 'src/jobs/api';
import { STANDARD } from 'src/make-it-ours/state';
import { calculation, exact, safeUrl } from 'src/pricing/display';
import { readSources } from 'src/pricing/read';
import { NO_ACCESS } from 'src/roles/viewer';

const id = 'a1a00000-0000-4000-8000-000003000001';
const sample = {
  listings: [{ id, propertyId: 'flat', dealType: 'SALE', askingPrice: egpMoney(1_800_000) }],
  properties: [{ id: 'flat', areaId: 'downtown', sizeM2: 120 }],
  areas: [{ id: 'downtown', name: 'وسط البلد' }],
  sightings: [
    { id: 'facebook', seenAt: '2026-10-10', price: egpMoney(1_750_000), priceUnit: 'TOTAL' },
    { id: 'office', seenAt: '2026-10-14', price: egpMoney(15_000), priceUnit: 'PER_M2' },
  ],
  deals: [{ id: 'signed', stage: 'CONTRACT_SIGNED', askingPrice: null, soldPrice: egpMoney(1_750_000) }],
  groupPosts: [{ id: 'original', sightingId: 'facebook' }],
  posts: [{ id: 'marketing' }],
};
const admin = { ...NO_ACCESS, canRead: () => true, canReadField: () => true };
const fixture = (rows: Record<string, unknown[]> = sample) => {
  const read = vi.fn<(plural: string, ...args: unknown[]) => Promise<unknown[]>>(async (plural) => structuredClone(rows[plural]));
  const readWhereIn = async <T,>(plural: string, ...params: unknown[]) => await read(plural, ...params) as T[];
  return { read, readWhereIn };
};

describe('one flat on the owner call', () => {
  it('keeps the signed ask blank, orders quotes and keeps marketing separate from original posts', async () => {
    const api = fixture();
    const result = await readSources(api, admin, id);
    expect(result?.deals?.[0].askingPrice).toBeNull();
    expect(result?.deals?.[0].soldPrice).toEqual(egpMoney(1_750_000));
    expect(result?.quotes?.map((row) => row.id)).toEqual(['office', 'facebook']);
    expect(result?.promotions).toEqual(sample.posts);
    expect(result?.originals).toEqual(sample.groupPosts);
    expect(api.read).toHaveBeenCalledWith('sightings', expect.any(String), 'propertyId', ['flat'], 'dealType: { eq: SALE }');
    expect(api.read).toHaveBeenCalledWith('deals', expect.any(String), 'listingId', [id], 'dealType: { eq: SALE }');
    expect(api.read).toHaveBeenCalledWith('groupPosts', expect.any(String), 'sightingId', ['facebook', 'office']);
  });

  it('requests each source identity only when the caller can read it', async () => {
    const api = fixture();
    const fields = (plural: string) => api.read.mock.calls.find(([key]) => key === plural)?.[1];
    await readSources(api, admin, id);
    expect(fields('listings')).toContain('sourcedBy { id name { firstName lastName } }');
    expect(fields('listings')).toContain('owner { id name { firstName lastName } }');
    expect(fields('listings')).toContain('createdBy { name source }');
    for (const term of ['downPaymentPercent', 'installmentYears', 'negotiable']) expect(fields('listings')).toContain(term);
    expect(fields('sightings')).toContain('poster { id name { firstName lastName } }');
    expect(fields('sightings')).toContain('recordedAt');
    expect(fields('sightings')).toContain('createdBy { name }');
    expect(fields('groupPosts')).toContain('authorLink');
    api.read.mockClear();
    const hidden = [LISTING.field.owner, LISTING.field.downPaymentPercent, LISTING.field.installmentYears, LISTING.field.negotiable, SIGHTING.field.createdBy, GROUP_POST.field.authorLink];
    await readSources(api, { ...admin, canReadField: (_, field) => !hidden.includes(field) }, id);
    expect(fields('listings')).not.toMatch(/owner|downPaymentPercent|installmentYears|negotiable/);
    expect(fields('listings')).toContain('sourcedBy');
    expect(fields('sightings')).not.toContain('createdBy');
    expect(fields('groupPosts')).not.toContain('authorLink');
    api.read.mockClear();
    await readSources(api, { ...admin, canReadField: (_, field) => field !== STANDARD.person.fields.name }, id);
    expect(fields('listings')).not.toMatch(/owner|sourcedBy|phones/);
    expect(fields('sightings')).not.toMatch(/poster|phones/);
  });

  it('never queries hidden sources or exposes a post via a hidden quote', async () => {
    const api = fixture();
    const result = await readSources(api, { ...NO_ACCESS, canRead: (key) => ![DEAL.object, SIGHTING.object, POST.object].includes(key) }, id);
    expect(result).toMatchObject({ quotes: null, promotions: null, deals: null, originals: [] });
    expect(api.read.mock.calls.map(([name]) => name)).toEqual(['listings', 'properties', 'areas']);
  });

  it('handles field-level denial separately from a failed read', async () => {
    const api = fixture();
    api.read.mockRejectedValueOnce(new Error('PERMISSION_DENIED'));
    expect(await readSources(api, admin, id)).toBeNull();
    api.read.mockRejectedValueOnce(new Error('offline'));
    await expect(readSources(api, admin, id)).rejects.toThrow('offline');
  });

  it('does not query the whole market for an unlinked rental', async () => {
    const api = fixture({ ...sample, listings: [{ id, propertyId: null, dealType: 'RENT' }] });
    expect(await readSources(api, admin, id)).toMatchObject({ home: null, quotes: [] });
    expect(api.read).toHaveBeenCalledWith('deals', expect.any(String), 'listingId', [id], 'dealType: { eq: RENT }');
    expect(api.read.mock.calls.map(([name]) => name)).toEqual(['listings', 'deals', 'posts']);
  });

  it('refuses missing access, malformed ids and missing listings', async () => {
    const api = fixture({ listings: [] });
    expect(await readSources(api, NO_ACCESS, id)).toBeNull();
    expect(await readSources(api, admin, 'bad')).toBeNull();
    expect(api.read).not.toHaveBeenCalled();
    expect(await readSources(api, admin, id)).toBeNull();
    expect(api.read).toHaveBeenCalledTimes(1);
  });

  it('keeps exact amounts even where abbreviated numbers look identical', () => {
    expect(exact(egpMoney(1_800_000))).toBe('1,800,000 جنيه');
    expect(exact(egpMoney(1_750_000))).toBe('1,750,000 جنيه');
    expect(exact(null)).toBe('مش مسجّل');
    expect(exact({ amountMicros: '12345678', currencyCode: 'USD' })).toBe('12.345678 USD');
    expect(calculation(egpMoney(1_750_000), 'TOTAL', 120).formula).toBe('1,750,000 ÷ 120 ≈ 14,583');
    expect(calculation(egpMoney(15_000), 'PER_M2', 120).formula).toBe('15,000 × 120 = 1,800,000');
    expect(calculation(egpMoney(350_000), 'PER_QIRAT', 175).formula).toBe('350,000 × 175 ÷ 175 = 350,000');
    expect(calculation(egpMoney(100), 'TOTAL', 0).formula).toBeNull();
    expect(calculation(null, 'TOTAL', 120).formula).toBeNull();
  });

  it('accepts only usable web links', () => {
    expect(safeUrl('https://facebook.com/posts/1')).toBe('https://facebook.com/posts/1');
    for (const link of [null, '', 'https://', 'javascript:alert(1)', 'https://test@example.com/']) expect(safeUrl(link)).toBeNull();
  });
});
