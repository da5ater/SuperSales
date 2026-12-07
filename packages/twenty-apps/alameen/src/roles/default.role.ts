import { defineApplicationRole } from 'twenty-sdk/define';

import { uid } from 'src/ids';

const DEFAULT_ROLE_UNIVERSAL_IDENTIFIER = uid('role.default');

// The role the app's own logic functions run with. U4 and U5 jobs read and write the app's
// objects; nothing here is a user role.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: 'عقارات الأمين',
  description: 'صلاحيات وظائف تطبيق عقارات الأمين',
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
});
