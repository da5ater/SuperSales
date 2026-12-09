import {
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewFilterOperand,
  ViewType,
} from 'twenty-sdk/define';

import { PERSON, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;

// A Leads board: People in one column per stage of `stageField`, only people who have that stage. A card
// made in a column gets that stage, so a lead added on the buyers' board is a buyer.
export const leadsBoard = (key: string, name: string, icon: string, position: number, stageField: string, stages: readonly string[]) => ({
  universalIdentifier: uid(key),
  name,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.KANBAN,
  icon,
  position,
  mainGroupByFieldMetadataUniversalIdentifier: stageField,
  fields: columns(key, [P.name.universalIdentifier, PERSON.temperature, PERSON.leadSource, PERSON.followUpAt, P.phones.universalIdentifier]),
  groups: kanbanGroups(key, stages),
  filters: [
    {
      universalIdentifier: uid(`${key}.filter.hasStage`),
      fieldMetadataUniversalIdentifier: stageField,
      operand: ViewFilterOperand.IS_NOT_EMPTY,
      value: '',
    },
  ],
});
