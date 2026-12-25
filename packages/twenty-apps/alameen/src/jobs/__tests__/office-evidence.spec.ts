import { describe, expect, it, vi } from 'vitest';

import { GROUP_POST, JOB_RUN, OFFICE, SIGHTING } from 'src/ids';
import { officeEvidence, type OfficeRequest } from 'src/jobs/office-evidence';
import { NO_ACCESS, type ViewerAccess } from 'src/roles/viewer';

const now = new Date('2026-12-25T10:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const officeId = 'a1a00000-0000-4000-8000-000005000001';
const viewer: ViewerAccess = {
  canRead: () => true, canReadField: () => true, canUpdate: () => true, canUpdateField: () => true,
};
const done = { status: 'DONE', runId: 'first', finishedAt: ago(0) };
const observation = { id: 'seen', source: 'FACEBOOK_GROUP', seenAt: ago(10), posterId: 'person', createdBy: { name: 'Recorder' } };
const post = { id: 'direct', officeId, sightingId: null, postedAt: ago(11), createdBy: { name: 'Recorder' } };

const fixture = () => {
  const rows: Record<string, unknown[]> = {
    companies: [{ relationship: 'PARTNER', listingsSeen: null }],
    people: [{ id: 'person', name: { firstName: 'سعيد' }, brokerStatus: null, brokerLikelihood: 'LOW' }],
    jobRuns: [done], sightings: [], groupPosts: [],
  };
  const select = vi.fn((table: string, fields: string, field: string, values: readonly string[]) => {
    expect(fields).not.toMatch(/phone|text|link/i);
    if (table === 'sightings') expect([field, values]).toEqual(['posterId', ['person']]);
    if (table === 'groupPosts' || table === 'people') expect(values).toEqual([officeId]);
    return rows[table];
  });
  const api = {
    readWhereIn: async <T>(table: string, fields: string, field: string, values: readonly string[]) =>
      select(table, fields, field, values) as T[],
  };
  const recount = vi.fn(async () => {
    rows.jobRuns = [{ ...done, runId: 'second' }];
    rows.companies = [{ relationship: 'PARTNER', listingsSeen: 1 }];
  });
  const read = (request: OfficeRequest = {}, access: ViewerAccess = viewer) =>
    officeEvidence(api, access, { officeId, ...request }, recount, now);
  return { rows, read, recount, select };
};

describe('office evidence', () => {
  it('keeps the original link, dates and both recorders on one contribution for the linked post', async () => {
    const { rows, read } = fixture();
    rows.companies = [{ relationship: 'PARTNER', listingsSeen: 1 }];
    rows.sightings = [observation];
    rows.groupPosts = [{ ...post, sightingId: observation.id, createdBy: { name: 'Original recorder' } }];
    expect(await read()).toMatchObject({ office: {
      state: 'checked', count: 1, items: [{
        kind: 'linked', id: observation.id, date: ago(10), author: { id: 'person', name: 'سعيد' }, enteredBy: 'Recorder',
        originals: [{ id: 'direct', postedAt: ago(11), enteredBy: 'Original recorder' }],
      }],
    } });
    rows.groupPosts.push({ ...post, id: 'other' });
    expect(await read()).toMatchObject({ office: {
      state: 'stale', items: [{ kind: 'linked' }, { kind: 'direct', id: 'other', author: null, originals: [] }],
    } });
  });

  it('withholds detail if the original-to-observation link is restricted', async () => {
    const { read, select } = fixture();
    const seat = { ...viewer, canReadField: (_: string, field: string) => field !== GROUP_POST.field.sighting };
    expect(await read({}, seat)).toMatchObject({ office: { state: 'restricted', items: [], canRetry: false } });
    expect(select.mock.calls.map(([table]) => table)).toEqual(['companies', 'people']);
  });

  it('names the person only on their observation, not the direct post or the record creator', async () => {
    const { rows, read } = fixture();
    rows.companies = [{ relationship: 'PARTNER', listingsSeen: 2 }];
    rows.sightings = [observation, { ...observation, source: 'REFERRAL' }, { ...observation, seenAt: ago(366) }];
    rows.groupPosts = [post, { ...post, postedAt: ago(366) }, { ...post, postedAt: null }];
    expect(await read()).toMatchObject({ status: 'ok', office: {
      state: 'checked', count: 2, relationship: 'PARTNER',
      people: [{ name: 'سعيد', brokerStatus: null, brokerLikelihood: 'LOW' }],
      items: [
        { kind: 'linked', date: ago(10), author: { id: 'person', name: 'سعيد' }, enteredBy: 'Recorder' },
        { kind: 'direct', date: ago(11), author: null, enteredBy: 'Recorder' },
      ],
    } });
  });

  it('distinguishes no run, failed, stale, running and checked with no posts', async () => {
    const { rows, read } = fixture();
    for (const [state, runs] of [
      ['pending', []], ['failed', [{ status: 'FAILED' }]], ['stale', [{ ...done, finishedAt: ago(2) }]],
      ['running', [{ status: 'RUNNING', heartbeatAt: ago(0) }]], ['stale', [{ status: 'RUNNING', heartbeatAt: ago(2) }]],
      ['checked', [done]],
    ] as const) {
      rows.jobRuns = [...runs];
      expect(await read()).toMatchObject({ office: { state, count: null, items: [], canRetry: state !== 'running' } });
    }
    rows.groupPosts = [post];
    expect(await read()).toMatchObject({ office: { state: 'stale', count: null, items: [{ kind: 'direct' }] } });
  });

  it('runs the calculation for the displayed revision and reads back the changed count and revision', async () => {
    const { rows, read, recount } = fixture();
    rows.sightings = [observation];
    const request = { retry: true, runId: 'first' };
    expect(await read(request)).toMatchObject({ office: { state: 'checked', count: 1, runId: 'second' } });
    expect(await read(request)).toEqual({ status: 'conflict' });
    rows.jobRuns = [{ ...done, status: 'RUNNING', heartbeatAt: ago(0) }];
    expect(await read(request)).toEqual({ status: 'conflict' });
    expect(recount).toHaveBeenCalledTimes(1);
  });

  it('does not read private sources for a restricted seat or recalculate on a missing office', async () => {
    const { rows, read, recount, select } = fixture();
    const request = { retry: true, runId: 'first' };
    expect(await read(request, NO_ACCESS)).toEqual({ status: 'forbidden' });
    expect(select).not.toHaveBeenCalled();
    const seat = { ...viewer, canRead: (id: string) => id !== SIGHTING.object };
    expect(await read({}, seat)).toMatchObject({ office: { state: 'restricted', items: [], canRetry: false } });
    expect(select.mock.calls.map(([table]) => table)).toEqual(['companies', 'people']);
    expect(await read(request, seat)).toEqual({ status: 'forbidden' });
    expect(await read(request, { ...viewer, canUpdate: (id) => id !== JOB_RUN.object })).toEqual({ status: 'forbidden' });
    expect(await read(request, { ...viewer, canUpdateField: (_, field) => field !== OFFICE.listingsSeen })).toEqual({ status: 'forbidden' });
    rows.companies = [];
    expect(await read(request)).toEqual({ status: 'missing' });
    expect(recount).not.toHaveBeenCalled();
  });
});
