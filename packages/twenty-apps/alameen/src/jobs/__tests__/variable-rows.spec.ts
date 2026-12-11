import { describe, expect, it } from 'vitest';

import { planVariableRows, type VariableRow } from 'src/jobs/variable-rows';

const row = (id: string, sideId: string | null, variableId: string | null, shown = true): VariableRow => ({ id, sideId, variableId, shown });
const live = (...ids: string[]) => new Set(ids);

describe('planVariableRows', () => {
  it('writes nothing when every row already matches its sides', () => {
    expect(planVariableRows([row('r1', 'd1', 'v1'), row('r2', 'd2', 'v1', false)], live('d1'), live('v1'))).toEqual([]);
  });

  it('hides a row whose deal or variable is in the trash', () => {
    expect(planVariableRows([row('r1', 'd1', 'v1'), row('r2', 'd2', 'v2')], live('d1', 'd2'), live('v1'))).toEqual([{ id: 'r2', value: false }]);
    expect(planVariableRows([row('r1', 'd1', 'v1')], live(), live('v1'))).toEqual([{ id: 'r1', value: false }]);
  });

  it('shows a hidden row again once both sides are live', () => {
    expect(planVariableRows([row('r1', 'd1', 'v1', false)], live('d1'), live('v1'))).toEqual([{ id: 'r1', value: true }]);
  });

  it('keeps a row shown while a side is not picked yet', () => {
    expect(planVariableRows([row('r1', 'd1', null), row('r2', null, 'v1')], live('d1'), live('v1'))).toEqual([]);
  });
});
