import { defineView } from 'twenty-sdk/define';

import { DEAL, uid } from 'src/ids';
import { groupedFieldsView } from 'src/views/fields';

const F = DEAL.field;
export const DEAL_FIELDS_VIEW = uid('view.deal.fields');

// The Deal page's fields: the terms, then each side's terms next to what the job derived for it.
export default defineView(
  groupedFieldsView(DEAL_FIELDS_VIEW, 'بيانات الصفقة', DEAL.object, [
    ['deal', 'الصفقة', [F.stage, F.dealType, F.askingPrice, F.soldPrice, F.agreedAt, F.buyerFoundVia, F.propertyFoundVia, F.notes]],
    ['buyer', 'جانب المشتري', [F.buyerPercent, F.buyerAgreedAmount, F.buyerExpected, F.buyerCollected, F.buyerUncollected, F.buyerCollection]],
    ['seller', 'جانب البايع', [F.sellerPercent, F.sellerAgreedAmount, F.sellerExpected, F.sellerCollected, F.sellerUncollected, F.sellerCollection]],
    ['shares', 'الشريك والوسيط', [F.partnerSharePercent, F.partnerShareAmount, F.realtorSharePercent, F.realtorShareAmount]],
    ['derived', 'محسوب', [F.commissionUncollected, F.commissionCollection, F.depositAmount, F.depositAt, F.pricePerM2, F.monthsToSell]],
    ['record', 'السجل', [F.createdAt, F.createdBy, F.updatedAt, F.updatedBy]],
  ]),
);
