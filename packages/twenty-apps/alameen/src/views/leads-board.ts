import {
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
  ViewType,
} from 'twenty-sdk/define';

import { PERSON, PERSON_B6C, uid } from 'src/ids';
import { columns, kanbanGroups } from 'src/views/columns';

const P = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields;

// A Leads board: People in one column per stage of `stageField`. The no-stage group is hidden, so only people
// who have that stage show, with no filter chip (Twenty draws an IS_NOT_EMPTY filter as an English
// "NotEmpty"). The card shows what the stage still needs (stageMissing) first. A card made in a column gets that stage, so a lead added on the buyers' board is a buyer.
export const leadsBoard = (key: string, name: string, icon: string, position: number, stageField: string, stages: readonly string[]) => ({
  universalIdentifier: uid(key),
  name,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: ViewType.KANBAN,
  icon,
  position,
  mainGroupByFieldMetadataUniversalIdentifier: stageField,
  fields: columns(key, [P.name.universalIdentifier, PERSON.stageMissing, PERSON.temperature, PERSON.leadSource, PERSON.followUpAt, PERSON_B6C.bookedAt, P.phones.universalIdentifier]),
  groups: kanbanGroups(key, stages),
});
