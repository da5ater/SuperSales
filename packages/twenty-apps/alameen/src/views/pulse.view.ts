import { defineView, ViewFilterGroupLogicalOperator, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { MODULES } from 'src/command-center/registry';
import { OPS_EVENT, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = OPS_EVENT.field;
const KEY = 'view.pulse';
export const PULSE_VIEW = uid(KEY);
const SHOWN_MODULES = MODULES.filter((module) => module.pulse === 'shown');
// With none shown the OR group would be empty and Twenty would show every event, private ones too: fail the build.
if (SHOWN_MODULES.length === 0) throw new Error("views/pulse.view.ts: no module declares pulse: 'shown', so the feed would show everything");
const SHOWN = uid(`${KEY}.group.shown`);

// النبض on اليوم: the event feed, newest first. Its filter is made from the modules that declare `pulse: 'shown'`
// (never a list written here), so a module added later, or one that stays private, cannot leak by omission.
// Twenty's text filter is a contains, so a module id must not hold another's: manifest.spec checks that.
export default defineView({
  universalIdentifier: PULSE_VIEW,
  name: 'النبض',
  objectUniversalIdentifier: OPS_EVENT.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconActivityHeartbeat',
  fields: columns(KEY, [F.name, F.occurredAt, F.person, F.listing, F.property]),
  filterGroups: [{ universalIdentifier: SHOWN, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: SHOWN_MODULES.map((module) => ({
    universalIdentifier: uid(`${KEY}.filter.module.${module.id}`),
    fieldMetadataUniversalIdentifier: F.module,
    operand: ViewFilterOperand.CONTAINS,
    value: module.id,
    viewFilterGroupUniversalIdentifier: SHOWN,
  })),
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.occurredAt`), fieldMetadataUniversalIdentifier: F.occurredAt, direction: ViewSortDirection.DESC }],
});
