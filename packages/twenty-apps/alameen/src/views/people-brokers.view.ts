import {
  defineView,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterGroupLogicalOperator,
  ViewFilterOperand,
  ViewSortDirection,
  ViewType,
} from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;
const KEY = 'view.people.brokers';
const group = (name: string) => uid(`${KEY}.group.${name}`);
const LISTED = group('listed');
const UNDECIDED_HIGH = group('undecidedHigh');

const filter = (name: string, fieldId: string, operand: ViewFilterOperand, value: string | string[], groupId: string) => ({
  universalIdentifier: uid(`${KEY}.filter.${name}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand,
  value,
  viewFilterGroupUniversalIdentifier: groupId,
});

// السماسرة on الناس: the people marked سمسار, and those nobody decided about yet whose likelihood is عالي.
// The person's part of onBrokerList (src/jobs/broker.ts); the office's relationship is not in this view.
export default defineView({
  universalIdentifier: uid(KEY),
  name: 'السماسرة',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconUserExclamation',
  position: 12,
  fields: columns(KEY, [
    P.name.universalIdentifier,
    PERSON.brokerLikelihood,
    PERSON.brokerStatus,
    PERSON.propertiesSeen,
    PERSON.postsSeen,
    PERSON.groupsSeen,
    P.company.universalIdentifier,
    P.phones.universalIdentifier,
  ]),
  filterGroups: [
    { universalIdentifier: LISTED, logicalOperator: ViewFilterGroupLogicalOperator.OR },
    { universalIdentifier: UNDECIDED_HIGH, logicalOperator: ViewFilterGroupLogicalOperator.AND, parentViewFilterGroupUniversalIdentifier: LISTED, positionInViewFilterGroup: 1 },
  ],
  filters: [
    filter('broker', PERSON.brokerStatus, ViewFilterOperand.IS, ['BROKER'], LISTED),
    filter('high', PERSON.brokerLikelihood, ViewFilterOperand.IS, ['HIGH'], UNDECIDED_HIGH),
    filter('undecided', PERSON.brokerStatus, ViewFilterOperand.IS_EMPTY, '', UNDECIDED_HIGH),
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.propertiesSeen`), fieldMetadataUniversalIdentifier: PERSON.propertiesSeen, direction: ViewSortDirection.DESC }],
});
