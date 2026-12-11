import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { CALL, CALL_B6C, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = CALL.field;
const KEY = 'view.calls.objections';
export const OBJECTIONS = ['NO_MIDDLEMAN', 'SELL_MYSELF', 'REFUSED_FEE', 'FAMILY_DECISION', 'LOW_BUDGET', 'OTHER'] as const;

// اعتراضات on المكالمات (#58): the calls where we heard an objection, newest first. "Contains any of them" rather
// than "not empty", whose chip Twenty draws in English.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'اعتراضات',
  objectUniversalIdentifier: CALL.object,
  type: ViewType.TABLE,
  icon: 'IconMessageExclamation',
  position: 1,
  fields: columns(KEY, [F.name, F.person, F.calledAt, CALL_B6C.objections, F.outcome, F.channel]),
  filters: [
    { universalIdentifier: uid(`${KEY}.filter.heard`), fieldMetadataUniversalIdentifier: CALL_B6C.objections, operand: ViewFilterOperand.CONTAINS, value: [...OBJECTIONS] },
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.calledAt`), fieldMetadataUniversalIdentifier: F.calledAt, direction: ViewSortDirection.DESC }],
});
