import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { PERSON, PERSON_B59, PERSON_B60, PERSON_B6C, PERSON_B63, PERSON_B73, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

export const PERSON_LEAD_FIELDS_VIEW = uid('view.person.leadFields');

// The lead's fields on the Person page's العميل tab. Twenty's own fields card on that page lists only the
// fields its view names, so ours would not show there.
export default defineView(
  fieldsView(PERSON_LEAD_FIELDS_VIEW, 'بيانات العميل', STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier, [
    PERSON.buyerStage,
    PERSON.sellerStage,
    PERSON.stageMissing,
    PERSON.followUpAt,
    PERSON_B6C.bookedAt,
    PERSON.temperature,
    PERSON.leadSource,
    PERSON_B59.funnelVersion,
    PERSON_B6C.firstMessageAt,
    PERSON_B6C.firstReplyAt,
    PERSON_B6C.replySpeed,
    PERSON.lostReason,
    PERSON.priceWanted,
    PERSON.moneyNeededBy,
    PERSON.residence,
    PERSON_B60.moneyReadiness,
    PERSON_B60.viewingMode,
    PERSON_B60.downPaymentAffordable,
    PERSON_B60.installmentYearsNeeded,
    PERSON.sourceWarmth,
    PERSON.asksALot,
    PERSON.brokerStatus,
    PERSON.brokerLikelihood,
    PERSON.propertiesSeen,
    PERSON.postsSeen,
    PERSON.groupsSeen,
    PERSON_B63.whatsappConsentAt,
    PERSON_B63.whatsappConsentHow,
    PERSON_B63.whatsappConsentScope,
    PERSON_B63.whatsappWithdrawnAt,
    PERSON_B63.inLeadsGroup,
    PERSON_B63.onBroadcastList,
    // #71: when this person is one of our realtors (Dad, the friend), their usual share of a deal.
    PERSON_B73.realtorSharePercent,
  ]),
);
