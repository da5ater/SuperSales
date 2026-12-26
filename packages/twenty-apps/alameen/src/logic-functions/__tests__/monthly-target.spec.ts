import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEAL, LISTING } from 'src/ids';
import route from 'src/logic-functions/monthly-target.logic-function';

const state = vi.hoisted(() => ({ hidden: '', read: vi.fn() }));

vi.mock('src/roles/viewer', async (original) => ({
  ...await original<typeof import('src/roles/viewer')>(),
  readViewerAccess: async () => ({ canRead: () => true, canReadField: (_: string, field: string) => field !== state.hidden }),
}));
vi.mock('src/jobs/buyer-observations', () => ({ canMeasureFunnel: () => false }));
vi.mock('src/jobs/api', async (original) => ({
  ...await original<typeof import('src/jobs/api')>(),
  createApi: () => ({ readAll: state.read }),
}));

const post = () => route.config.handler({} as Parameters<typeof route.config.handler>[0]);

describe('monthly target inventory visibility', () => {
  beforeEach(() => {
    state.hidden = '';
    state.read.mockReset().mockResolvedValue([]);
  });

  it('returns a readable empty snapshot separately from the worksheet', async () => {
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 } }, inventoryGap: { buyers: [], homes: [], sales: [] } });
  });

  it('does not query hidden inventory fields or lose the existing worksheet', async () => {
    state.hidden = LISTING.field.askingPrice;
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 } }, inventoryGap: null });
    expect(state.read.mock.calls.map(([table]) => table)).not.toContain('listings');
  });

  it('hides the comparison on nested permission denial', async () => {
    state.read.mockImplementation(async (table: string) => {
      if (table === 'wishes') throw new Error('PERMISSION_DENIED');
      return [];
    });
    expect(await post()).toMatchObject({ report: { worksheet: { actual: 0 } }, inventoryGap: null });
  });

  it('does not disclose inventory when the underlying report is restricted', async () => {
    state.hidden = DEAL.field.stage;
    expect(await post()).toEqual({ report: null, inventoryGap: null });
    expect(state.read).not.toHaveBeenCalled();
  });
});
