import { defineLogicFunction } from 'twenty-sdk/define';

import { deals } from 'src/command-center/modules/deals.module';
import { LOGIC_FUNCTION_B12 } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { planVariableRows } from 'src/jobs/variable-rows';
import { tracked } from 'src/running/track';

type Row = { id: string; variableId: string | null; shown: boolean } & Record<'dealId' | 'callId', string | null>;

// Every 5 minutes: which variable rows of deals and calls are shown, from which deals, calls and variables are
// live (src/jobs/variable-rows.ts). A full pass: rows are a few per deal and call. Trashed rows are not read: they stay
// as they are. Writes only rows whose value changed, so a second run writes nothing.
const handler = async () => {
  const started = Date.now();
  const api = createApi();
  const ids = async (plural: string) => new Set((await api.readAll<{ id: string }>(plural, 'id')).map((r) => r.id));
  const [deals, calls, variables, dealRows, callRows] = await Promise.all([
    ids('deals'),
    ids('calls'),
    ids('variables'),
    api.readAll<Row>('dealVariables', 'id dealId variableId shown'),
    api.readAll<Row>('callVariables', 'id callId variableId shown'),
  ]);
  const toRows = (rows: Row[], side: 'dealId' | 'callId') => rows.map((r) => ({ id: r.id, sideId: r[side], variableId: r.variableId, shown: r.shown }));
  const write = (singular: string, plural: string, changes: { id: string; value: boolean }[]) =>
    api.updateByValue(singular, plural, changes, (shown) => ({ shown }));

  const written = {
    dealRows: await write('DealVariable', 'DealVariables', planVariableRows(toRows(dealRows, 'dealId'), deals, variables)),
    callRows: await write('CallVariable', 'CallVariables', planVariableRows(toRows(callRows, 'callId'), calls, variables)),
  };
  const summary = {
    read: { deals: deals.size, calls: calls.size, variables: variables.size, dealRows: dealRows.length, callRows: callRows.length },
    written,
    apiCalls: api.calls(),
    ms: Date.now() - started,
  };

  console.log(JSON.stringify(summary));
  return summary;
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION_B12.variableRows,
  name: 'variable-rows',
  description: 'Every 5 minutes: hide the variable rows of trashed deals, calls and variables, show them again on restore',
  timeoutSeconds: 60,
  handler: tracked(deals, 'variableRows', handler),
  cronTriggerSettings: { pattern: '*/5 * * * *' },
});
