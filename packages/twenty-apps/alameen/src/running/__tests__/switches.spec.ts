import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defineModule, job } from 'src/command-center/contract';
import { switchId } from 'src/command-center/jobs';
import { trackedFunction } from 'src/running/track';

// The switch rows the tracker reads, and every jobRun write it makes, through createApi.
const twenty = vi.hoisted(() => ({ off: new Set<string>(), down: false, reads: 0, jobRunWrites: 0 }));
vi.mock('src/jobs/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('src/jobs/api')>()),
  createApi: () => ({
    readAll: async (plural: string, _fields: string, filter: string) => {
      if (plural !== 'opsSwitches') return [];
      twenty.reads++;
      if (twenty.down) throw new Error('GraphQL graphql 500: down');
      const ids = JSON.parse(/in: (\[[^\]]*\])/.exec(filter)![1]) as string[];
      return ids.map((id) => ({ id, off: twenty.off.has(id) }));
    },
    createMany: async () => {
      twenty.jobRunWrites++;
      return 1;
    },
    gql: async () => {
      twenty.jobRunWrites++;
      return { updateJobRuns: [{ id: 'x', stopRequestedAt: null }] };
    },
  }),
}));

const blank = { pulse: 'private', events: {}, commands: {}, decisions: {}, reactions: {}, writes: [] } as const;
const crm = defineModule({
  ...blank,
  id: 'crm',
  label: 'العملاء',
  jobs: {
    nightly: job('بالليل', { function: 'fn-nightly' }),
    onEdit: job('حدث', { function: 'fn-edit' }, { lane: 'hidden' }),
    free: job('حر', { function: 'fn-free' }),
  },
  health: { jobs: {} },
  switches: { matching: { label: 'المطابقة', jobs: ['nightly', 'onEdit'] } },
});
const MATCHING = switchId('crm', 'matching');

describe('kill switches in the tracker', () => {
  beforeEach(() => {
    Object.assign(twenty, { off: new Set<string>(), down: false, reads: 0, jobRunWrites: 0 });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('never runs a switched-off job, returns paused and writes no jobRun, on every lane', async () => {
    twenty.off.add(MATCHING);
    const work = vi.fn(async () => 'ran');
    const onPaused = vi.fn(async () => undefined);
    const shown = trackedFunction(crm, 'nightly', work, { onPaused });
    const hidden = trackedFunction(crm, 'onEdit', work);
    const turnedAway = trackedFunction(crm, 'nightly', work, { only: () => false });

    expect(await shown.handler({ id: 1 })).toEqual({ paused: 'crm.matching' });
    expect(await hidden.handler({})).toEqual({ paused: 'crm.matching' });
    expect(await turnedAway.handler({})).toEqual({ paused: 'crm.matching' });
    expect(work).not.toHaveBeenCalled();
    expect(onPaused).toHaveBeenCalledWith({ id: 1 });
    expect(twenty.jobRunWrites).toBe(0);
  });

  it('runs the job while its switch is on, reading it on every call', async () => {
    const tracked = trackedFunction(crm, 'nightly', async () => 'ran');
    expect(await tracked.handler({})).toBe('ran');
    expect(await tracked.handler({})).toBe('ran');
    expect(twenty.reads).toBe(2);
  });

  it('fails the function when the switch cannot be read, and never runs the job', async () => {
    twenty.down = true;
    const work = vi.fn(async () => 'ran');
    await expect(trackedFunction(crm, 'nightly', work).handler({})).rejects.toThrow('down');
    expect(work).not.toHaveBeenCalled();
  });

  it('reads nothing for a job no switch covers', async () => {
    twenty.off.add(MATCHING);
    expect(await trackedFunction(crm, 'free', async () => 'ran').handler({})).toBe('ran');
    expect(twenty.reads).toBe(0);
  });
});
