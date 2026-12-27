import { defineView } from 'twenty-sdk/define';

import { DEAL, DEAL_B59, DEAL_B67, DEAL_B73, uid } from 'src/ids';
import { groupedFieldsView } from 'src/views/fields';

const F = DEAL.field;
export const DEAL_FIELDS_VIEW = uid('view.deal.fields');

// The Deal page's fields: the terms, then each side's terms next to what the job derived for it.
export default defineView(
  groupedFieldsView(DEAL_FIELDS_VIEW, 'بيانات الصفقة', DEAL.object, [
    ['deal', 'الصفقة', [F.stage, F.dealType, F.askingPrice, F.soldPrice, F.agreedAt, F.collectionDueDate, F.collectionFollowUpDate, F.buyerFoundVia, F.propertyFoundVia, DEAL_B59.funnelVersion, F.notes]],
    ['buyer', 'جانب المشتري', [F.buyerPercent, F.buyerAgreedAmount, F.buyerExpected, F.buyerCollected, F.buyerUncollected, F.buyerCollection]],
    ['seller', 'جانب البايع', [F.sellerPercent, F.sellerAgreedAmount, F.sellerExpected, F.sellerCollected, F.sellerUncollected, F.sellerCollection]],
    ['shares', 'الشريك والوسيط', [F.partnerSharePercent, F.partnerShareAmount, DEAL_B73.partnerPaidAmount, DEAL_B73.partnerOwedAmount, F.realtorSharePercent, F.realtorShareAmount, F.partnerTermsHistory]],
    ['referral', 'الترشيح', [DEAL_B67.referralReward, DEAL_B67.referralRewardTerms, DEAL_B67.referralRewardStatus, DEAL_B67.referralRewardPaidAt]],
    ['derived', 'محسوب', [F.commissionUncollected, F.commissionCollection, F.depositAmount, F.depositAt, F.pricePerM2, F.monthsToSell]],
    ['record', 'السجل', [F.createdAt, F.createdBy, F.updatedAt, F.updatedBy]],
  ]),
);
