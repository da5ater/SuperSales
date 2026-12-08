import { defineApplicationRole, SystemPermissionFlag } from 'twenty-sdk/define';

import { uid } from 'src/ids';

const DEFAULT_ROLE_UNIVERSAL_IDENTIFIER = uid('role.default');

// The role the app's own logic functions run with. The jobs read and write records; make-it-ours
// changes Twenty's own objects and fields (DATA_MODEL). Nothing here is a user role.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: 'عقارات الأمين',
  description: 'صلاحيات وظائف تطبيق عقارات الأمين',
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  permissionFlagUniversalIdentifiers: [SystemPermissionFlag.DATA_MODEL],
});
