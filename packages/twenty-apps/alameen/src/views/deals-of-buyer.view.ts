import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';
import { columns } from 'src/views/columns';
import { onCurrentRecord, sortBy } from 'src/views/on-current-record';

const F = DEAL.field;
export const DEALS_OF_BUYER_VIEW = uid('view.person.buyerDeals');

export default defineView({
  universalIdentifier: DEALS_OF_BUYER_VIEW,
  name: 'صفقات المشتري',
  objectUniversalIdentifier: DEAL.object,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconHomeDollar',
  fields: columns(DEALS_OF_BUYER_VIEW, [F.name, F.property, F.stage, F.agreedAt]),
  filters: [onCurrentRecord(DEALS_OF_BUYER_VIEW, F.buyer)],
  sorts: [sortBy(DEALS_OF_BUYER_VIEW, F.agreedAt, ViewSortDirection.DESC)],
});
