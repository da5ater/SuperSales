import { defineView, ViewKey, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';
import { columns, withSum } from 'src/views/columns';

const F = DEAL.field;
const KEY = 'view.deals';
export const DEALS_VIEW = uid(KEY);

// Every deal, newest agreement first, with expected vs collected per side and the total still owed.
export default defineView({
  universalIdentifier: DEALS_VIEW,
  name: 'الصفقات',
  objectUniversalIdentifier: DEAL.object,
  key: ViewKey.INDEX,
  type: ViewType.TABLE,
  icon: 'IconHomeDollar',
  position: 0,
  fields: withSum(
    columns(KEY, [
      F.name,
      F.stage,
      F.property,
      F.buyer,
      F.seller,
      F.soldPrice,
      F.buyerExpected,
      F.buyerCollected,
      F.sellerExpected,
      F.sellerCollected,
      F.commissionUncollected,
      F.commissionCollection,
      F.agreedAt,
    ]),
    [F.commissionUncollected],
  ),
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.agreedAt`), fieldMetadataUniversalIdentifier: F.agreedAt, direction: ViewSortDirection.DESC }],
});
