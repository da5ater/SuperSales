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
const KEY = 'view.today.followUps';
export const FOLLOW_UPS_VIEW = uid(KEY);
const group = (name: string) => uid(`${KEY}.group.${name}`);
const ALL = group('all');
const DUE = group('due');
const BUYER_OPEN = group('buyerOpen');
const SELLER_OPEN = group('sellerOpen');

const filter = (name: string, fieldId: string, operand: ViewFilterOperand, value: string | string[], groupId: string) => ({
  universalIdentifier: uid(`${KEY}.filter.${name}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand,
  value,
  viewFilterGroupUniversalIdentifier: groupId,
});

// The متابعات النهارده section of اليوم: people whose follow-up date is today or past, oldest first, unless
// they are lost as a buyer or as a seller. Twenty's "is not" leaves out an empty stage, so each stage test is
// "is not lost, or empty".
export default defineView({
  universalIdentifier: FOLLOW_UPS_VIEW,
  name: 'متابعات النهارده',
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.TABLE_WIDGET,
  icon: 'IconCalendarDue',
  fields: columns(KEY, [P.name.universalIdentifier, PERSON.followUpAt, PERSON.buyerStage, PERSON.sellerStage, PERSON.temperature, P.phones.universalIdentifier]),
  filterGroups: [
    { universalIdentifier: ALL, logicalOperator: ViewFilterGroupLogicalOperator.AND },
    { universalIdentifier: DUE, logicalOperator: ViewFilterGroupLogicalOperator.OR, parentViewFilterGroupUniversalIdentifier: ALL, positionInViewFilterGroup: 0 },
    { universalIdentifier: BUYER_OPEN, logicalOperator: ViewFilterGroupLogicalOperator.OR, parentViewFilterGroupUniversalIdentifier: ALL, positionInViewFilterGroup: 1 },
    { universalIdentifier: SELLER_OPEN, logicalOperator: ViewFilterGroupLogicalOperator.OR, parentViewFilterGroupUniversalIdentifier: ALL, positionInViewFilterGroup: 2 },
  ],
  filters: [
    filter('dueInPast', PERSON.followUpAt, ViewFilterOperand.IS_IN_PAST, '', DUE),
    filter('dueToday', PERSON.followUpAt, ViewFilterOperand.IS_TODAY, '', DUE),
    filter('buyerNotLost', PERSON.buyerStage, ViewFilterOperand.IS_NOT, ['LOST'], BUYER_OPEN),
    filter('buyerEmpty', PERSON.buyerStage, ViewFilterOperand.IS_EMPTY, '', BUYER_OPEN),
    filter('sellerNotLost', PERSON.sellerStage, ViewFilterOperand.IS_NOT, ['LOST'], SELLER_OPEN),
    filter('sellerEmpty', PERSON.sellerStage, ViewFilterOperand.IS_EMPTY, '', SELLER_OPEN),
  ],
  sorts: [{ universalIdentifier: uid(`${KEY}.sort.followUpAt`), fieldMetadataUniversalIdentifier: PERSON.followUpAt, direction: ViewSortDirection.ASC }],
});
