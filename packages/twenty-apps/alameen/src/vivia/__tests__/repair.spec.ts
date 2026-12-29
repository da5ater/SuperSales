import { describe, expect, it } from 'vitest';

import { switchId } from 'src/command-center/jobs';
import { LISTING, MEDIA, PROPERTY } from 'src/ids';
import { NO_ACCESS } from 'src/roles/viewer';
import { repairListing, type RepairRequest } from 'src/vivia/repair';

const now = new Date('2026-12-18T00:00:00Z');
const listingId = '11111111-1111-4111-8111-111111111111';
const propertyId = '22222222-2222-4222-8222-222222222222';
const operator = { canRead: () => true, canUpdate: () => true, canReadField: () => true, canUpdateField: () => true };
const floor = { listingId, action: 'save', propertyId, propertyType: 'APARTMENT', field: 'floor', prior: null, value: 0 };

function fixture(relink?: 'duringSwitch' | 'afterWrite') {
  const listing = {
    id: listingId, status: 'AVAILABLE', name: 'Garden sale', updatedAt: now.toISOString(), propertyId, askingPrice: { amountMicros: 500 }, lastConfirmedAt: now.toISOString(),
    viviaReady: false, viviaMissing: [] as string[], viviaProgress: null as number | null,
  };
  const property = {
    propertyType: 'APARTMENT', frontage: null, permittedUse: null, irrigation: null, roadAccess: null,
    deletedAt: null, id: propertyId, area: {}, sizeM2: 120, rooms: null, floor: null, finishing: 'LUX', licenceStatus: 'LICENSED',
  };
  const media = ['LIVING_ROOM', 'KITCHEN', 'BATH', 'VIEW', 'BUILDING'].map((shot) => ({
    id: shot, shot, listingId, visibility: 'PUBLIC', checksum: shot, deletedAt: null, file: [{}], kind: 'PHOTO', stage: 'RAW',
  }));
  const switches: { id: string; off: boolean }[] = [];
  const tables: Record<string, { id: string }[]> = { listings: [listing], properties: [property], medias: media, opsSwitches: switches };
  const writes: unknown[] = [];
  const api: Parameters<typeof repairListing>[0] = {
    gql: async <T>() => structuredClone({ listing: { ...listing, property }, medias: { edges: [] } }) as T,
    readAll: async <T>(plural: string) => {
      if (relink === 'duringSwitch' && plural === 'opsSwitches') listing.propertyId = 'another-property';
      return structuredClone(tables[plural]) as T[];
    },
    updateByValue: async (singular, _plural, changes, data, guard) => {
      const target = singular === 'Listing' ? listing : property;
      for (const change of changes) {
        expect(change.id).toBe(target.id);
        writes.push([change.id, data(change.value), guard]);
        Object.assign(target, data(change.value));
        if (relink === 'afterWrite' && target === property) listing.propertyId = 'another-property';
      }
      return changes.length;
    },
  };
  const run = (request: RepairRequest = { action: 'check', listingId }) => repairListing(api, operator, request, now, 'seat');
  return { run, listing, property, media, writes, api, switches };
}

describe('listing repair', () => {
  it('checks a blank score, saves ground and rooms, and reopens after expiry, clear and media changes', async () => {
    const { api, run, listing, property, media, writes } = fixture();
    expect(await run({ action: 'read', listingId })).toMatchObject({ checklist: {
      viviaProgress: 13 / 16, viviaMissing: ['ROOMS', 'FLOOR', 'EDITED_VIDEO'], internalClip: null,
    } });
    expect(writes).toEqual([]);
    await run();
    expect(listing.viviaProgress).toBe(13 / 16);
    expect(await run(floor)).toMatchObject({ ok: true, saved: true, checked: true });
    expect(property.floor).toBe(0);
    expect(writes[1]).toEqual([propertyId, { floor: 0 }, 'propertyType: { eq: APARTMENT } floor: { is: NULL }']);
    expect(listing.viviaProgress).toBe(14 / 16);
    await run({ ...floor, field: 'rooms', value: 3 });
    expect(property.rooms).toBe(3);
    expect(listing.viviaProgress).toBe(15 / 16);
    media.push({ ...media[0], kind: 'VIDEO' });
    await run();
    expect(listing.viviaMissing).toEqual(['EDITED_VIDEO']);
    media[5].stage = 'EDITED';
    await run();
    expect(listing).toMatchObject({ viviaProgress: 1, viviaReady: true, viviaMissing: [] });
    await run({ ...floor, prior: 0, value: null });
    expect(listing).toMatchObject({ viviaProgress: 15 / 16, viviaReady: false, viviaMissing: ['FLOOR'] });
    media[5].visibility = 'INTERNAL';
    Object.assign(media[5], { name: 'Garden 13 · VIDEO' });
    expect(await run({ action: 'read', listingId })).toMatchObject({ checklist: {
      internalClip: 'Garden 13 · VIDEO', viviaProgress: 14 / 16, viviaMissing: ['FLOOR', 'EDITED_VIDEO'],
    } });
    const restricted = { ...operator, canReadField: (_object: string, field: string) => field !== MEDIA.field.file };
    const review = await repairListing(api, restricted, { action: 'read', listingId }, now);
    expect(review).toMatchObject({ ok: true });
    expect(review).not.toHaveProperty('checklist.internalClip');
    expect(JSON.stringify(review)).not.toContain('Garden 13');
    listing.lastConfirmedAt = '2026-11-01T00:00:00Z';
    await run();
    expect(listing.viviaMissing).toEqual(['FLOOR', 'EDITED_VIDEO', 'CONFIRMED']);
  });

  it.each([null, '   '])('distinguishes an internal attachment named %j from an absent clip', async name => {
    const { media, run } = fixture();
    media.push({ ...media[0], kind: 'VIDEO', stage: 'EDITED', visibility: 'INTERNAL', ...{ name } });
    expect(await run({ action: 'read', listingId })).toMatchObject({ checklist: { internalClip: '' } });
  });

  it('keeps each answer when switching type, and refuses stale or inapplicable edits', async () => {
    const { run, property, writes } = fixture();
    const change = (prior: string, value: string) => run({ ...floor, field: 'propertyType', propertyType: prior, prior, value });
    await run(floor);
    await run({ ...floor, field: 'rooms', value: 3 });
    expect(await change('APARTMENT', 'SHOP')).toMatchObject({ ok: true, checklist: { editable: ['propertyType', 'floor', 'frontage', 'permittedUse'] } });
    const count = writes.length;
    expect(await run({ ...floor, prior: 0, value: 4 })).toEqual({ ok: false, reason: 'changed' });
    expect(await run({ ...floor, field: 'rooms', propertyType: 'SHOP', prior: 3, value: 2 })).toEqual({ ok: false, reason: 'access' });
    expect(await change('SHOP', 'UNKNOWN')).toEqual({ ok: false, reason: 'invalid' });
    expect(writes).toHaveLength(count);
    const shop = { ...floor, field: 'frontage', propertyType: 'SHOP', value: '٤ متر' };
    expect(await run(shop)).toMatchObject({ ok: true, saved: true });
    expect(await run(shop)).toEqual({ ok: false, reason: 'changed' });
    expect(await change('SHOP', 'AGRICULTURAL_LAND')).toMatchObject({
      ok: true, checklist: { editable: ['propertyType', 'irrigation', 'roadAccess'] },
    });
    expect(await change('AGRICULTURAL_LAND', 'APARTMENT')).toMatchObject({
      ok: true, checklist: { editable: ['propertyType', 'floor', 'rooms'] },
    });
    expect(property).toMatchObject({ propertyType: 'APARTMENT', floor: 0, rooms: 3, frontage: '٤ متر', irrigation: null });
    await change('APARTMENT', 'SHOP');
    expect(await run({ ...shop, prior: '٤ متر', value: null })).toMatchObject({ ok: true, saved: true });
    expect(property.frontage).toBeNull();
  });

  it('uses the signed-in locale and checks permission for the exact field', async () => {
    const { api, writes } = fixture();
    const viewer = { ...operator, locale: 'en-US', canUpdateField: (_object: string, field: string) => field !== PROPERTY.field.propertyType };
    const read = await repairListing(api, viewer, { action: 'read', listingId }, now);
    expect(read).toMatchObject({ ok: true, checklist: { english: true, editable: ['floor', 'rooms'] } });
    const edit = { ...floor, field: 'propertyType', prior: 'APARTMENT', value: 'SHOP' };
    expect(await repairListing(api, viewer, edit, now)).toEqual({ ok: false, reason: 'access' });
    expect(writes).toHaveLength(0);
  });

  it('never writes through stale links, bad input, restricted fields or a paused switch', async () => {
    const { run, writes, api, switches } = fixture();
    for (const patch of [{ propertyId: listingId }, { prior: 4 }, { field: 'rooms' }, { field: 'owner' }, { value: 1.1 }, { value: -1 }, { value: '0' }]) {
      expect(await run({ ...floor, ...patch })).toMatchObject({ ok: false });
    }
    for (const viewer of [NO_ACCESS, { ...operator, canUpdateField: (object: string) => object !== PROPERTY.object }]) {
      expect(await repairListing(api, viewer, floor, now)).toEqual({ ok: false, reason: 'access' });
    }
    switches.push({ id: switchId('vivia', 'vivia'), off: true });
    expect(await run(floor)).toEqual({ ok: false, reason: 'paused' });
    expect(writes).toEqual([]);
  });

  it('refuses to write when the link changes while reading the switch', async () => {
    const { run, property, writes } = fixture('duringSwitch');
    expect(await run({ ...floor, value: 4 })).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toEqual([]);
    expect(property.floor).toBeNull();
  });

  it('reports a committed write on the previous property when a relink races the mutation', async () => {
    const { run, property } = fixture('afterWrite');
    expect(await run({ ...floor, value: 4 })).toEqual({ ok: false, reason: 'savedRelinked' });
    expect(property.floor).toBe(4);
  });

  it('distinguishes a lost race from a confirmed save whose evaluation failed', async () => {
    const { run, api, property } = fixture();
    const update = api.updateByValue;
    api.updateByValue = async () => 0;
    expect(await run(floor)).toEqual({ ok: false, reason: 'changed' });
    api.updateByValue = async (...args) => {
      if (args[0] === 'Listing') throw new Error('offline');
      return update(...args);
    };
    expect(await run(floor)).toEqual({ ok: false, reason: 'savedUnchecked' });
    expect(property.floor).toBe(0);
  });
});

describe('limited reply permission', () => {
  const enable = { listingId, action: 'enableReplies', propertyId, prior: null, replyScope: 'seat', updatedAt: now.toISOString(), status: 'AVAILABLE' };

  const withdraw = { ...enable, action: 'withdrawOffer', confirmedName: 'Garden sale', stopMarketingAndReplies: true };

  it('withdraws just the named offer in one guarded write and recovers paused for office confirmation', async () => {
    const { run, writes, property } = fixture();
    const original = structuredClone(property);
    const granted = await run(enable);
    if (!granted.ok) throw new Error(granted.reason);
    const prior = granted.checklist.limitedReplies;
    const removed = await run({ ...withdraw, prior });
    if (!removed.ok) throw new Error(removed.reason);
    expect(removed.checklist).toMatchObject({ status: 'WITHDRAWN', repliesEnabled: false, limitedReplies: expect.stringMatching(/^off:/) });
    expect(writes[1]).toEqual([listingId, { limitedReplies: removed.checklist.limitedReplies, status: 'WITHDRAWN' },
      expect.stringContaining(`limitedReplies: { eq: "${prior}" } propertyId: { eq: "${propertyId}" } status: { eq: AVAILABLE } name: { eq: "Garden sale" }`)]);
    const withdrawn = { ...enable, status: 'WITHDRAWN', prior: removed.checklist.limitedReplies };
    expect(await run(withdrawn)).toEqual({ ok: false, reason: 'changed' });
    const recovered = await run({ ...withdrawn, action: 'recoverOffer' });
    if (!recovered.ok) throw new Error(recovered.reason);
    expect(recovered.checklist).toMatchObject({ status: 'UNCONFIRMED', repliesEnabled: false });
    expect(recovered.checklist.limitedReplies).not.toBe(withdrawn.prior);
    expect(await run({ ...enable, status: 'UNCONFIRMED', prior: recovered.checklist.limitedReplies })).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toHaveLength(3);
    expect(property).toEqual(original);
  });

  it('rejects incomplete confirmation, stale snapshots, expired grants and restricted seats', async () => {
    const { api, run, writes, listing } = fixture();
    for (const change of [
      { stopMarketingAndReplies: false }, { confirmedName: 'Garden rental' }, { propertyId: listingId },
      { replyScope: 'foreign' }, { status: 'SOLD' }, { updatedAt: 'stale' }, { prior: 'off:old' },
    ]) expect(await run({ ...withdraw, ...change })).toMatchObject({ ok: false });
    const seat = { ...operator, canUpdateField: (_object: string, field: string) => field !== LISTING.field.status };
    expect(await repairListing(api, seat, withdraw, now, 'seat')).toEqual({ ok: false, reason: 'access' });
    expect(await repairListing(api, operator, withdraw, now, null)).toEqual({ ok: false, reason: 'access' });
    listing.lastConfirmedAt = '2020-01-01';
    expect(await run(enable)).toEqual({ ok: false, reason: 'changed' });
    listing.status = 'SOLD';
    expect(await run({ ...withdraw, status: 'SOLD' })).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toEqual([]);
  });

  it.each([null, ''])('guards the SQL NULL first grant when Twenty reads %j and rejects replay after revoke', async (initial) => {
    const { run, listing, writes, switches } = fixture();
    Object.assign(listing, { limitedReplies: initial });
    const read = await run({ action: 'read', listingId });
    if (!read.ok) throw new Error(read.reason);
    expect(read.checklist.limitedReplies).toBeNull();
    const firstEnable = { ...enable, prior: read.checklist.limitedReplies };
    const result = await run(firstEnable);
    if (!result.ok) throw new Error(result.reason);
    expect(result.checklist.repliesEnabled).toBe(true);
    const revision = result.checklist.limitedReplies;
    expect(writes).toEqual([[listingId, { limitedReplies: revision }, `and: [{ updatedAt: { gte: "${now.toISOString()}" } }, { updatedAt: { lt: "${new Date(+now + 1).toISOString()}" } }] or: [{ not: { limitedReplies: { is: NOT_NULL } } }, { limitedReplies: { in: [""] } }] propertyId: { eq: "${propertyId}" } status: { eq: AVAILABLE }`]]);
    switches.push({ id: switchId('vivia', 'vivia'), off: true });
    const revoke = await run({ ...enable, action: 'revokeReplies', prior: revision });
    if (!revoke.ok) throw new Error(revoke.reason);
    expect(revoke.checklist.repliesEnabled).toBe(false);
    expect(writes[1]).toEqual([listingId, { limitedReplies: revoke.checklist.limitedReplies }, expect.stringContaining(`limitedReplies: { eq: "${revision}" } propertyId: { eq: "${propertyId}" } status: { eq: AVAILABLE }`)]);
    expect(revoke.checklist.limitedReplies).toMatch(/^off:/);
    expect(await run(firstEnable)).toEqual({ ok: false, reason: 'changed' });
    expect(await run({ ...enable, prior: revoke.checklist.limitedReplies })).toEqual({ ok: false, reason: 'paused' });
    expect(writes).toHaveLength(2);
    expect(listing).toMatchObject({ viviaReady: false, viviaMissing: [], viviaProgress: null });
  });

  it('can revoke after unlinking but never grant, withdraw or replay against a different link', async () => {
    const { run, listing, writes } = fixture();
    const grant = await run(enable);
    if (!grant.ok) throw new Error(grant.reason);
    const prior = grant.checklist.limitedReplies;
    Object.assign(listing, { propertyId: null });
    const pause = { ...enable, action: 'revokeReplies', propertyId: null, prior };
    for (const request of [{ ...pause, propertyId }, { ...pause, replyScope: 'foreign' },
      { ...enable, propertyId: null, prior }, { ...withdraw, propertyId: null, prior }]) {
      expect(await run(request)).toEqual({ ok: false, reason: 'changed' });
    }
    expect(writes).toHaveLength(1);
    expect(await run(pause)).toMatchObject({ ok: true, checklist: { limitedReplies: expect.stringMatching(/^off:/) } });
    expect(writes[1]).toEqual([listingId, expect.anything(), expect.stringContaining('propertyId: { is: NULL }')]);
    listing.propertyId = propertyId;
    expect(await run({ listingId, action: 'read' })).toMatchObject({ checklist: { repliesEnabled: false } });
    expect(await run(pause)).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toHaveLength(2);
  });

  it('rejects a first grant without a usable update time before any write', async () => {
    const { run, listing, writes } = fixture();
    listing.updatedAt = '';
    expect(await run(enable)).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toEqual([]);
  });

  it('does not retry an uncertain permission write or expose server errors', async () => {
    const { run, api, writes } = fixture();
    const update = api.updateByValue;
    api.updateByValue = async (...args) => {
      await update(...args);
      throw new Error('GraphQL data validation error');
    };
    expect(await run(enable)).toEqual({ ok: false, reason: 'permissionUnchecked' });
    expect(writes).toHaveLength(1);
    expect(await run({ ...enable, prior: '' })).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toHaveLength(1);
  });

  it('previews only verified facts for an operator and withholds them after expiry, pause or revoke', async () => {
    const { run, listing, switches, api, writes } = fixture();
    const preview = { listingId, action: 'preview' };
    const blocked = { ok: true, preview: expect.stringMatching(/^مفيش رد متاح/) };
    expect(await run(preview)).toMatchObject(blocked);
    const grant = await run(enable);
    if (!grant.ok) throw new Error(grant.reason);
    listing.lastConfirmedAt = new Date().toISOString();
    expect(await run(preview)).toMatchObject({ ok: true, preview: 'المساحة 120 متر مربع. الدور لسه مش متأكد عندي. تحب أتأكد لك، ولا نتكلم فيه وقت المعاينة؟' });
    expect(await repairListing(api, NO_ACCESS, preview, now)).toEqual({ ok: false, reason: 'access' });
    listing.lastConfirmedAt = '2020-01-01';
    expect(await run(preview)).toMatchObject(blocked);
    listing.lastConfirmedAt = new Date().toISOString();
    switches.push({ id: switchId('vivia', 'vivia'), off: true });
    expect(await run(preview)).toMatchObject(blocked);
    await run({ ...enable, action: 'revokeReplies', prior: grant.checklist.limitedReplies });
    switches.length = 0;
    expect(await run(preview)).toMatchObject(blocked);
    expect(writes).toHaveLength(2);
  });

  it('rejects access loss, a different property and a lost compare-and-set', async () => {
    const { api, run, writes } = fixture();
    for (const viewer of [NO_ACCESS, { ...operator, canUpdateField: () => false }]) {
      expect(await repairListing(api, viewer, enable, now, 'seat')).toEqual({ ok: false, reason: 'access' });
    }
    expect(await run({ ...enable, propertyId: listingId })).toEqual({ ok: false, reason: 'changed' });
    api.updateByValue = async () => 0;
    expect(await run(enable)).toEqual({ ok: false, reason: 'changed' });
    expect(writes).toEqual([]);
  });
});
