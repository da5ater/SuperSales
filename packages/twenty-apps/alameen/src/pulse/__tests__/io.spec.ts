import { describe, expect, it, vi } from 'vitest';

import { type Api } from 'src/command-center/contract';
import { uid } from 'src/ids';
import { markSeen, readNewCards } from 'src/pulse/io';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const LISTING = '22222222-2222-4222-8222-222222222222';

const apiWith = (tables: Record<string, unknown[]>, createError?: Error) => {
  const created: unknown[] = [];
  const api = {
    readAll: vi.fn(async (plural: string) => tables[plural] ?? []),
    readWhereIn: vi.fn(async (plural: string) => tables[plural] ?? []),
    createMany: vi.fn(async (_s: string, _p: string, rows: unknown[]) => {
      if (createError) throw createError;
      created.push(...rows);
      return rows.length;
    }),
    gql: vi.fn(async () => ({})),
  } as unknown as Api;
  return { api, created };
};

const listing = { id: LISTING, name: 'عرض', createdAt: '2026-12-10T10:00:00.000Z', listedAt: null, status: 'AVAILABLE', dealType: 'RENT', askingPrice: null, property: null, sourcedBy: null, createdBy: null };

describe('readNewCards', () => {
  it('cards the new listings this user has not opened, with the first photo by sortOrder', async () => {
    const { api } = apiWith({
      listings: [listing],
      medias: [
        { listingId: LISTING, sortOrder: 2, createdAt: '2026-12-10T09:00:00Z', thumbnail: [{ url: 'http://x/second.webp' }] },
        { listingId: LISTING, sortOrder: 1, createdAt: '2026-12-10T09:30:00Z', thumbnail: [{ url: 'http://x/first.webp' }] },
        { listingId: LISTING, sortOrder: 0, createdAt: '2026-12-10T09:30:00Z', thumbnail: [] },
      ],
    });
    expect(await readNewCards(api, USER, NOW)).toMatchObject([{ id: LISTING, deal: 'إيجار', photoUrl: 'http://x/first.webp' }]);
  });

  it('leaves out a listing this user has a seen row for', async () => {
    const { api } = apiWith({ listings: [listing], listingSeens: [{ listingId: LISTING }] });
    expect(await readNewCards(api, USER, NOW)).toEqual([]);
  });

  it('refuses a user id that is not a UUID rather than put it in a query', async () => {
    await expect(readNewCards(apiWith({ listings: [listing] }).api, 'x" } }', NOW)).rejects.toThrow('not a UUID');
  });
});

describe('markSeen', () => {
  it('writes one row under an id from the listing and the user, with the user\'s name', async () => {
    const { api, created } = apiWith({ listings: [{ id: LISTING }], workspaceMembers: [{ name: { firstName: 'محمد', lastName: 'خاطر' } }] });
    expect(await markSeen(api, USER, LISTING, NOW)).toEqual({ ok: true });
    expect(created).toEqual([{ id: uid(`listingSeen.${LISTING}.${USER}`), name: 'محمد خاطر', listingId: LISTING, userId: USER, seenAt: NOW.toISOString() }]);
  });

  it('counts a second open as seen and restores a trashed row', async () => {
    const { api } = apiWith({ listings: [{ id: LISTING }], listingSeens: [{ deletedAt: NOW.toISOString() }] }, new Error('A duplicate entry was detected'));
    expect(await markSeen(api, USER, LISTING, NOW)).toEqual({ ok: true });
    expect(api.gql).toHaveBeenCalledWith(expect.stringContaining('restoreListingSeens'), { id: uid(`listingSeen.${LISTING}.${USER}`) });
  });

  // A restore needs soft delete, which the team seats lack (#82): a live row is left alone.
  it('counts a second open of a live row as seen without restoring it', async () => {
    const { api } = apiWith({ listings: [{ id: LISTING }], listingSeens: [{ deletedAt: null }] }, new Error('A duplicate entry was detected'));
    expect(await markSeen(api, USER, LISTING, NOW)).toEqual({ ok: true });
    expect(api.gql).not.toHaveBeenCalled();
  });

  it('answers ok:false for a listing that is not there and rethrows any other failure', async () => {
    expect(await markSeen(apiWith({ listings: [] }).api, USER, LISTING, NOW)).toMatchObject({ ok: false });
    await expect(markSeen(apiWith({ listings: [{ id: LISTING }] }, new Error('boom')).api, USER, LISTING, NOW)).rejects.toThrow('boom');
  });
});
