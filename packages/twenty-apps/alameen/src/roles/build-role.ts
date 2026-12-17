import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { APP_OBJECTS } from 'src/ids';
import {
  APP_OBJECT_ACCESS,
  type AppObjectKey,
  type ObjectAccess,
  READ_ONLY_FIELDS,
  RESTRICTED_FIELDS,
  type Seat,
  STANDARD_OBJECT_ACCESS,
  type StandardObjectKey,
} from 'src/roles/access';

// Every object a seat has a row for, with that seat's access: the app's objects and Twenty's own non-system ones.
export const seatObjectAccess = (seat: Seat): { object: string; access: ObjectAccess }[] => [
  ...(Object.keys(APP_OBJECT_ACCESS) as AppObjectKey[]).map((key) => ({ object: APP_OBJECTS[key].object, access: APP_OBJECT_ACCESS[key][seat] })),
  ...(Object.keys(STANDARD_OBJECT_ACCESS) as StandardObjectKey[]).flatMap((key) => {
    const access = STANDARD_OBJECT_ACCESS[key];
    return access === 'system' ? [] : [{ object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS[key].universalIdentifier, access: access[seat] }];
  }),
];

// A seat's role: nothing by default, an explicit row with all four rights for every object (so no right comes from
// a default that may change), no settings, tools or permission flags, and assignable to people only.
export const buildRole = (seat: Seat, { universalIdentifier, label, description, icon }: { universalIdentifier: string; label: string; description: string; icon: string }) => ({
  universalIdentifier,
  label,
  description,
  icon,
  canReadAllObjectRecords: false,
  canUpdateAllObjectRecords: false,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  canUpdateAllSettings: false,
  canAccessAllTools: false,
  canBeAssignedToUsers: true,
  canBeAssignedToAgents: false,
  canBeAssignedToApiKeys: false,
  permissionFlagUniversalIdentifiers: [],
  objectPermissions: seatObjectAccess(seat).map(({ object, access }) => ({
    objectUniversalIdentifier: object,
    canReadObjectRecords: access !== 'none',
    canUpdateObjectRecords: access === 'edit',
    canSoftDeleteObjectRecords: false,
    canDestroyObjectRecords: false,
  })),
  fieldPermissions: [
    ...RESTRICTED_FIELDS[seat].map(({ object, field }) => ({
      objectUniversalIdentifier: object,
      fieldUniversalIdentifier: field,
      canReadFieldValue: false,
      canUpdateFieldValue: false,
    })),
    // Read, not write: canReadFieldValue stays unset, since Twenty refuses a field permission that grants
    // (ONLY_FIELD_RESTRICTION_ALLOWED).
    ...READ_ONLY_FIELDS[seat].map(({ object, field }) => ({
      objectUniversalIdentifier: object,
      fieldUniversalIdentifier: field,
      canUpdateFieldValue: false,
    })),
  ],
});
