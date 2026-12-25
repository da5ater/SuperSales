import {
  defineView,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterGroupLogicalOperator,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { PERSON, PERSON_B63, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.whatsapp';
const MEMBERS = uid(`${KEY}.group.members`);

const filter = (name: string, fieldId: string) => ({
  universalIdentifier: uid(`${KEY}.filter.${name}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand: ViewFilterOperand.IS,
  value: 'true',
  viewFilterGroupUniversalIdentifier: MEMBERS,
});

// واتساب on الناس (#63): everyone in the leads-only group or on the broadcast list, with when and how they
// agreed. Sorted by consent date, oldest first, so a member with no consent on record stands out at one end.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'واتساب',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconBrandWhatsapp',
  position: 17,
  fields: columns(KEY, [
    P.name.universalIdentifier,
    PERSON_B63.inLeadsGroup,
    PERSON_B63.onBroadcastList,
    PERSON_B63.whatsappConsentAt,
    PERSON_B63.whatsappConsentHow,
    PERSON_B63.whatsappConsentScope,
    PERSON_B63.whatsappWithdrawnAt,
    PERSON.buyerStage,
    P.phones.universalIdentifier,
  ]),
  filterGroups: [{ universalIdentifier: MEMBERS, logicalOperator: ViewFilterGroupLogicalOperator.OR }],
  filters: [filter('group', PERSON_B63.inLeadsGroup), filter('broadcast', PERSON_B63.onBroadcastList)],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.consentAt`), fieldMetadataUniversalIdentifier: PERSON_B63.whatsappConsentAt, direction: ViewSortDirection.ASC }],
});
