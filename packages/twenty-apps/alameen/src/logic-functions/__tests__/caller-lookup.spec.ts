import { beforeEach, describe, expect, it, vi } from 'vitest';

import route, { type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';

const { readAll, canRead } = vi.hoisted(() => ({ readAll: vi.fn(), canRead: vi.fn() }));
vi.mock('src/jobs/api', () => ({ createApi: () => ({ readAll }) }));
vi.mock('src/roles/viewer', () => ({ readViewerAccess: async () => ({ canRead }) }));

const search = (query: unknown) =>
  route.config.handler({ body: { query } } as Parameters<typeof route.config.handler>[0]) as Promise<CallerAnswer>;

describe('incoming caller', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    canRead.mockReturnValue(true);
    readAll.mockResolvedValue([
      { id: 'a', name: { firstName: 'هالة', lastName: 'عينة' }, phones: { primaryPhoneNumber: '٠١٠ ٩٩٩٩ ٠٠١٤' }, notes: 'private' },
      { id: 'b', name: { firstName: 'هالة', lastName: 'تجربة' }, phones: { primaryPhoneNumber: '01099990015', additionalPhones: [{ number: '1099990014', callingCode: '+20' }] } },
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
});
