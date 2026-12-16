import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { OPS_SWITCH, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = OPS_SWITCH.field;

// Every switch a person flipped, the last flipped first. Reached from Settings, not the menu.
export default defineView({
  universalIdentifier: uid('view.opsSwitches'),
  name: 'كل مفاتيح الإيقاف',
  objectUniversalIdentifier: OPS_SWITCH.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconToggleRight',
  position: 0,
  fields: columns('view.opsSwitches', [F.name, F.off, F.module, F.switchKey, F.changedAt, F.changedBy, F.version]),
  sorts: [{ universalIdentifier: uid('view.opsSwitches.sort.changedAt'), fieldMetadataUniversalIdentifier: F.changedAt, direction: ViewSortDirection.DESC }],
});
