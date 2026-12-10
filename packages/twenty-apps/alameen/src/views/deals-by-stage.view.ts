import { AggregateOperations, defineView, ViewType } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const F = DEAL.field;
const KEY = 'view.deals.byStage';

// Deals in one column per stage, each column headed by the commission still owed in it.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'الصفقات حسب المرحلة',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.KANBAN,
  icon: 'IconLayoutKanban',
  position: 1,
  mainGroupByFieldMetadataUniversalIdentifier: F.stage,
  kanbanAggregateOperation: AggregateOperations.SUM,
  kanbanAggregateOperationFieldMetadataUniversalIdentifier: F.commissionUncollected,
  fields: columns(KEY, [F.name, F.property, F.soldPrice, F.commissionUncollected, F.commissionCollection]),
  groups: kanbanGroups(KEY, ['AGREED', 'CONTRACT_SIGNED', 'CLOSED', 'FELL_THROUGH']),
});
