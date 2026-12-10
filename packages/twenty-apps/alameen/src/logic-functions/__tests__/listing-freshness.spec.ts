import { beforeEach, describe, expect, it, vi } from 'vitest';

import listingFreshness from 'src/logic-functions/listing-freshness.logic-function';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-10T06:00:00Z');

// A workspace with one member, one listing unconfirmed for 31 days (a call task, then UNCONFIRMED) and one
// open freshness task whose listing was withdrawn (marked done). `eventsDown` makes every opsEvent create fail.
const twenty = vi.hoisted(() => ({
  eventsDown: false,
  created: {} as Record<string, number>,
  updated: {} as Record<string, string[]>,
}));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => {
    const updateByValueIds = async (_singular: string, plural: string, changes: readonly { id: string }[]) => {
      const ids = changes.map((c) => c.id);
      twenty.updated[plural] = [...(twenty.updated[plural] ?? []), ...ids];
      return ids;
    };
    return {
      readAll: async (plural: string, _fields: string, filter = '') => {
        if (plural === 'workspaceMembers') return [{ id: 'member', userEmail: 'agent@example.com' }];
        if (plural === 'listings') {
          return [{ id: 'stale', name: 'شقة', status: 'AVAILABLE', lastConfirmedAt: new Date(NOW - 31 * DAY).toISOString(), ownerId: null }];
        }
        if (plural === 'tasks' && filter.includes('status: { in: [TODO, IN_PROGRESS] }')) {
          return [{ id: 'old-task', assigneeId: 'member', taskTargets: { edges: [{ node: { targetListingId: 'gone' } }] } }];
        }
        return [];
      },
      readWhereIn: async (plural: string) =>
        plural === 'listings'
          ? [{ id: 'gone', name: 'فيلا', status: 'WITHDRAWN', lastConfirmedAt: new Date(NOW - 90 * DAY).toISOString(), ownerId: null, deletedAt: null }]
          : [],
      createMany: async (_singular: string, plural: string, rows: readonly unknown[]) => {
        if (plural === 'OpsEvents' && twenty.eventsDown) throw new Error('GraphQL graphql 500: events down');
        twenty.created[plural] = (twenty.created[plural] ?? 0) + rows.length;
        return rows.length;
      },
      updateByValueIds,
      updateByValue: async (...args: Parameters<typeof updateByValueIds>) => (await updateByValueIds(...args)).length,
      calls: () => 0,
    };
  },
}));

const run = () => listingFreshness.config.handler({} as Parameters<typeof listingFreshness.config.handler>[0]) as Promise<{ written: Record<string, number> }>;

describe('listing-freshness', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(twenty, { eventsDown: false, created: {}, updated: {} });
  });

  it('reports the listing it unconfirmed as an event', async () => {
    const { written } = await run();
    expect(written).toMatchObject({ unconfirmed: 1, events: 1, eventsFailed: 0 });
    expect(twenty.created.OpsEvents).toBe(1);
  });

  it('makes and settles its tasks when the events cannot be written, and counts the events it lost', async () => {
    twenty.eventsDown = true;
    const { written } = await run();
    expect(written).toMatchObject({ tasks: 1, taskTargets: 1, unconfirmed: 1, tasksDone: 1, events: 0, eventsFailed: 1 });
    expect(twenty.updated.Tasks).toContain('old-task');
  });
});
