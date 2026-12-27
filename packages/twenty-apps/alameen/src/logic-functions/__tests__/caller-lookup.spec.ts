import { DatabaseSync } from 'node:sqlite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import panel from 'src/front-components/caller-lookup.front-component';
import ownerCalled from 'src/logic-functions/owner-called.logic-function';
import route, { type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';

const { readAll, canRead, canUpdate, gql } = vi.hoisted(() => ({ readAll: vi.fn(), canRead: vi.fn(), canUpdate: vi.fn(), gql: vi.fn() }));
vi.mock('twenty-sdk/front-component', () => ({
  useFrontComponentExecutionContext: (select: (context: { locale: string }) => string) => select({ locale: 'ar-SA' }),
}));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('src/jobs/api')>(),
  createApi: () => ({ readAll, gql }),
}));
vi.mock('src/roles/viewer', () => ({ readViewerAccess: async () => ({ canRead, canUpdate }) }));

const search = (query: unknown, extra: Record<string, unknown> = {}) =>
  route.config.handler({ body: { query, ...extra } } as Parameters<typeof route.config.handler>[0]) as Promise<CallerAnswer>;

describe('incoming caller', () => {
  it('keeps the Arabic panel RTL when Twenty drops the dir attribute', () => {
    const html = renderToStaticMarkup(createElement(panel.config.component));
    expect(html).toMatch(/^<div[^>]*style="[^"]*direction:rtl/);
  });

  beforeEach(() => {
    vi.resetAllMocks();
    canRead.mockReturnValue(true);
    canUpdate.mockReturnValue(true);
    readAll.mockResolvedValue([
      { id: 'a', name: { firstName: 'هالة', lastName: 'عينة' }, phones: { primaryPhoneNumber: '٠١٠ ٩٩٩٩ ٠٠١٤' }, notes: 'private' },
      { id: 'b', updatedAt: '2026-10-01T00:00:00Z', name: { firstName: 'هالة', lastName: 'تجربة' }, phones: { primaryPhoneNumber: '01099990015', additionalPhones: [{ number: '1099990014', callingCode: '+20' }] } },
      { id: 'c', name: { firstName: 'Other' }, phones: { primaryPhoneNumber: '01199990014' } },
    ]);
  });

  it.each(['01099990014', '+20 10 9999 0014', '٠١٠٩٩٩٩٠٠١٤', '00201099990014'])('keeps separate primary and secondary matches for %s', async (query) => {
    expect(await search(query)).toEqual({ ok: true, matches: [
      { id: 'a', name: 'هالة عينة', ending: '0014' },
      { id: 'b', name: 'هالة تجربة', ending: '0014' },
    ] });
    const [table, fields, filter] = readAll.mock.calls[0];
    expect(table).toBe('people');
    expect(fields).toBe('id name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCallingCode additionalPhones }');
    expect(filter).toContain('mergedIntoId: { is: NULL }');
    expect(filter).toContain('deletedAt: { is: NULL }');
    expect(filter).toContain('additionalPhones');
  });

  it('includes mixed-script numbers in both phone fields before comparing full keys', async () => {
    const people = [
      { id: 'a', name: { firstName: 'أ' }, phones: { primaryPhoneNumber: '0109999 ٠0١-4' } },
      { id: 'b', name: { firstName: 'ب' }, phones: { additionalPhones: [{ number: '0109999 0۰1 ۴' }] } },
      { id: 'c', phones: { primaryPhoneNumber: '01199990014' } },
      { id: 'd', phones: { primaryPhoneNumber: '01099990015' } },
    ];
    let candidateIds: string[] = [];
    readAll.mockImplementationOnce((_table, _fields, filter: string) => {
      const clauses = [...filter.matchAll(/(primaryPhoneNumber|additionalPhones): \{ like: "([^"]+)"/g)];
      const db = new DatabaseSync(':memory:');
      try {
        const like = db.prepare('SELECT ? LIKE ? AS hit');
        const candidates = people.filter(({ phones }) => clauses.some(([, field, pattern]) => {
          const value = field === 'primaryPhoneNumber' ? phones.primaryPhoneNumber : JSON.stringify(phones.additionalPhones);
          return like.get(value ?? '', pattern)?.hit;
        }));
        candidateIds = candidates.map(({ id }) => id);
        return candidates;
      } finally {
        db.close();
      }
    });
    const result = await search('01099990014');
    expect(candidateIds).toEqual(['a', 'b', 'c']);
    expect(result).toEqual({ ok: true, matches: [
      { id: 'a', name: 'أ', ending: '0014' },
      { id: 'b', name: 'ب', ending: '0014' },
    ] });
  });

  it('narrows a repeated name without revealing unrelated phone numbers', async () => {
    expect(await search('هالة')).toEqual({ ok: true, matches: [
      { id: 'a', name: 'هالة عينة', ending: '0014' },
      { id: 'b', name: 'هالة تجربة', ending: '0015' },
    ] });
    expect(await search('هالة  تجربة')).toEqual({ ok: true, matches: [{ id: 'b', name: 'هالة تجربة', ending: '0015' }] });
    expect(await search('other')).toEqual({ ok: true, matches: [{ id: 'c', name: 'Other', ending: '0014' }] });
  });

  it('distinguishes a new number from a failed read', async () => {
    expect(await search('01099990018')).toEqual({ ok: true, matches: [] });
    readAll.mockRejectedValueOnce(new Error('private'));
    expect(await search('01099990018')).toEqual({ ok: false, reason: expect.not.stringContaining('private') });
  });

  it.each(['', '0014', '01000000000', '%_', null, {}])('rejects malformed input %s before searching', async (query) => {
    expect(await search(query)).toMatchObject({ ok: false });
    expect(readAll).not.toHaveBeenCalled();
  });

  it('does not search for a seat without access to people', async () => {
    canRead.mockReturnValue(false);
    expect(await search('هالة')).toMatchObject({ ok: false });
    expect(readAll).not.toHaveBeenCalled();
  });

  const write = async (query: string, request: Record<string, unknown>) => {
    const review = await search(query, { review: true });
    if (!review.ok || !review.revision) throw new Error('Missing caller revision');
    return search(query, { confirmed: true, revision: review.revision, ...request });
  };

  it('makes one minimal person with a stable retry id across number formats', async () => {
    const request = { action: 'create', name: 'متصل عينة' };
    const first = await write('01099990018', request);
    expect(first).toMatchObject({ ok: true, savedId: expect.any(String) });
    expect(await write('+201099990018', request)).toEqual(first);
    expect(gql.mock.calls[0][1].data).toEqual({ id: expect.any(String), name: { firstName: 'متصل', lastName: 'عينة' },
      phones: { primaryPhoneNumber: '1099990018', primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' } });
  });

  it('requires a separate shared-line choice and never edits relatives', async () => {
    const name = 'ابن عينة';
    expect(await write('01099990014', { action: 'create', name })).toMatchObject({ ok: false });
    expect(await write('01099990014', { action: 'reassign', name, previousId: 'a' })).toMatchObject({ ok: false });
    expect(await write('01099990014', { action: 'share', name })).toMatchObject({ ok: true });
    expect(gql).toHaveBeenCalledTimes(1);
    expect(gql.mock.calls[0][0]).toContain('createPerson');
  });

  it('adds a verified number once, preserving all other numbers and refusing a different owner', async () => {
    const request = { action: 'add', personId: 'b' };
    expect(await write('هالة تجربة', { ...request, phone: '01099990015' })).toMatchObject({ savedId: 'b' });
    expect(await write('هالة تجربة', { ...request, phone: '01199990014' })).toMatchObject({ ok: false });
    expect(gql).not.toHaveBeenCalled();
    gql.mockResolvedValue({ updatePeople: [{ id: 'b' }] });
    expect(await write('هالة تجربة', { ...request, phone: '01099990018' })).toMatchObject({ savedId: 'b' });
    expect(gql.mock.calls[0][1].data.phones).toMatchObject({ primaryPhoneNumber: '01099990015',
      additionalPhones: [{ number: '1099990014' }, { number: '1099990018' }] });
  });

  it('reassigns only the selected line after saving its new owner and reports a partial write', async () => {
    const request = { action: 'reassign', previousId: 'b', name: 'متصل جديد' };
    gql.mockResolvedValue({ updatePeople: [{ id: 'b' }] });
    expect(await write('01099990015', request)).toMatchObject({ ok: true });
    expect(gql.mock.calls[0][0]).toContain('createPerson');
    expect(gql.mock.calls[1][1]).toMatchObject({ id: 'b', data: { phones: { primaryPhoneNumber: '1099990014', additionalPhones: [] } } });
    gql.mockResolvedValue({ updatePeople: [] });
    expect(await write('01099990015', request)).toMatchObject({ ok: false, reason: expect.stringContaining('الملف القديم') });
  });

  it('does not attach a listing to a relative or former owner through quick-add', async () => {
    for (const phone of ['01099990014', '01099990015']) {
      const body = { action: 'save', ownerName: 'ابن عينة', phone, propertyType: 'APARTMENT', dealType: 'SALE' };
      expect(await ownerCalled.config.handler({ body } as Parameters<typeof ownerCalled.config.handler>[0])).toMatchObject({ ok: false });
    }
    expect(gql).not.toHaveBeenCalled();
  });

  it('refuses stale, unconfirmed and unauthorized writes', async () => {
    const request = { action: 'share', name: 'ابن عينة' };
    for (const change of [{ revision: 'old' }, { confirmed: false }, { action: 'merge', keeperId: 'a', duplicateId: 'b' }]) {
      expect(await write('01099990014', { ...request, ...change })).toMatchObject({ ok: false });
    }
    canUpdate.mockReturnValue(false);
    expect(await write('01099990014', request)).toMatchObject({ ok: false });
    expect(gql).not.toHaveBeenCalled();
  });
});
