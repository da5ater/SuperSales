import { describe, expect, it } from 'vitest';

import { switchId } from 'src/command-center/jobs';
import { createApi } from 'src/jobs/api';
import { type InboundPolicy, limitedReplyFacts } from 'src/vivia/limited-replies';

const now = new Date('2026-12-23T00:00:00Z');
const policy: InboundPolicy = { direction: 'inbound', audience: 'direct', channelAllowed: true, consent: true, optedOut: false, humanTakeover: false, paused: false };

function fixture() {
  const property = { propertyType: 'APARTMENT', deletedAt: null, id: 'flat', floor: 0, rooms: 3, sizeM2: 90, area: { name: 'وسط البلد' }, titleHolder: 'private' };
  const listing = {
    id: 'one', propertyId: property.id, property, limitedReplies: 'on:one:flat:11111111-1111-4111-8111-111111111111',
    lastConfirmedAt: now.toISOString(), status: 'AVAILABLE', bottomPrice: 123, owner: 'private',
    askingPrice: { amountMicros: '5000000', currencyCode: 'EGP' }, posts: [{ status: 'DRAFT', caption: 'private' }],
  };
  const video = { id: 'edited', listingId: 'one', visibility: 'PUBLIC', kind: 'VIDEO', stage: 'EDITED', shot: null, checksum: 'hash', deletedAt: null, file: [{ fileId: 'file' }] };
  const switches: { id: string; off: boolean }[] = [];
  const media = [video];
  const tables: Record<string, unknown[]> = { listings: [listing], medias: media, opsSwitches: switches };
  const calls: string[] = [];
  const api = {
    gql: async <T>() => structuredClone({ listing, medias: { edges: media.map((node) => ({ node })) } }) as T,
    readAll: async <T>(plural: string) => {
      calls.push(plural);
      return structuredClone(tables[plural]) as T[];
    },
  };
  const facts = (read = async () => policy) => limitedReplyFacts(api, 'one', read, () => now);
  return { api, facts, listing, property, switches, media, video, calls };
}

describe('limited inbound facts', () => {
  const grantedListing = process.env.VIVIA_GRANTED_LISTING;
  if (grantedListing) {
    it('reads the granted listing locality on the installed stack', async () => {
      const facts = await limitedReplyFacts(createApi(), grantedListing, async () => policy);
      expect(facts?.area).toBe('وسط البلد - دسوق (عينة)');
    });
  }

  it('withholds facts for a deleted or mismatched property', async () => {
    const { facts, property } = fixture();
    Object.assign(property, { deletedAt: now.toISOString() });
    expect(await facts()).toBeNull();
    Object.assign(property, { deletedAt: null, id: 'another' });
    expect(await facts()).toBeNull();
  });

  it('projects only live public facts and drops each missing value independently', async () => {
    const { facts, property, listing, media } = fixture();
    const expected = {
      available: true, propertyType: 'APARTMENT', questions: [], area: 'وسط البلد', floor: 0, rooms: 3, sizeM2: 90, finishing: null, licenceStatus: null,
      askingPrice: { amountMicros: 5000000, currencyCode: 'EGP' }, videoIds: ['edited'],
    };
    expect(await facts()).toEqual(expected);
    for (const field of ['floor', 'rooms', 'area', 'sizeM2'] as const) {
      const prior = property[field];
      Object.assign(property, { [field]: null });
      expect(await facts()).toEqual({ ...expected, [field]: null });
      Object.assign(property, { [field]: prior });
    }
    Object.assign(listing, { askingPrice: null });
    expect(await facts()).toEqual({ ...expected, askingPrice: null });
    media.length = 0;
    expect(await facts()).toEqual({ ...expected, askingPrice: null, videoIds: [] });
  });

  it.each([{ visibility: 'INTERNAL' }, { stage: 'RAW' }, { listingId: 'two' }, { shot: 'PAPERS' },
    { checksum: null }, { deletedAt: 'today' }, { file: [] }, { kind: 'DOCUMENT' }])('keeps unsafe media out %o', async (change) => {
    const { facts, video } = fixture();
    Object.assign(video, change);
    expect(await facts()).toMatchObject({ videoIds: [], rooms: 3 });
  });

  it.each([{ property: null }, { propertyId: 'other' }, { status: 'RESERVED' }, { status: 'UNCONFIRMED' },
    { lastConfirmedAt: '2026-11-23T00:00:00Z' }, { lastConfirmedAt: 'invalid' }, { lastConfirmedAt: '2027-01-01' },
    { limitedReplies: null }, { limitedReplies: 'on:one:flat:bad' }])('holds the whole listing %o', async (change) => {
    const { facts, listing } = fixture();
    Object.assign(listing, change);
    expect(await facts()).toBeNull();
  });

  it.each<Partial<InboundPolicy>>([{ direction: 'outbound' }, { audience: 'group' }, { channelAllowed: false }, { consent: false }, { optedOut: true }, { humanTakeover: true }, { paused: true }])('honours holds %o', async (change) => {
    const { facts, calls } = fixture();
    expect(await facts(async () => ({ ...policy, ...change }))).toBeNull();
    expect(calls).toEqual([]);
  });

  it('honours a Vivia pause during the last channel check', async () => {
    const { facts, switches } = fixture();
    let checks = 0;
    expect(await facts(async () => {
      if (++checks === 2) switches.push({ id: switchId('vivia', 'vivia'), off: true });
      return policy;
    })).toBeNull();
  });

  it('rejects takeover while fetching facts and non-finite sizes', async () => {
    const { facts, property } = fixture();
    let checks = 0;
    expect(await facts(async () => ({ ...policy, humanTakeover: ++checks === 3 }))).toBeNull();
    property.sizeM2 = Infinity;
    expect(await facts()).toMatchObject({ sizeM2: null });
  });

  it('rejects a changed permission during the last channel check', async () => {
    const { facts, listing } = fixture();
    let checks = 0;
    expect(await facts(async () => {
      if (++checks === 3) listing.limitedReplies = 'off:paused';
      return policy;
    })).toBeNull();
  });

  it('checks the current video after the channel policy returns', async () => {
    const { facts, video } = fixture();
    let checks = 0;
    expect(await facts(async () => {
      if (++checks === 2) video.visibility = 'INTERNAL';
      return policy;
    })).toMatchObject({ videoIds: [], floor: 0 });
  });

  it('fails closed across listings, pause, revocation and takeover during a read', async () => {
    const { facts, api, listing, switches } = fixture();
    expect(await limitedReplyFacts(api, 'two', async () => policy)).toBeNull();
    switches.push({ id: switchId('vivia', 'vivia'), off: true });
    expect(await facts()).toBeNull();
    switches.length = 0;
    let checks = 0;
    expect(await facts(async () => ({ ...policy, humanTakeover: ++checks > 1 }))).toBeNull();
    checks = 0;
    expect(await facts(async () => {
      if (++checks === 2) listing.limitedReplies = 'off:revoked';
      return policy;
    })).toBeNull();
  });
});
