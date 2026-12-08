import { defineApplicationRole, SystemPermissionFlag } from 'twenty-sdk/define';

import { uid } from 'src/ids';

const DEFAULT_ROLE_UNIVERSAL_IDENTIFIER = uid('role.default');

// The role the app's own logic functions run with. The jobs read and write records. make-it-ours
// changes Twenty's own objects and fields (DATA_MODEL) and its record-page cards and menu items
// (LAYOUTS): those two flags, not canUpdateAllSettings, which would also grant roles, API keys, security
// and billing. VIEWS would not help: Twenty checks view writes against a user or API key, never an app.
// Nothing here is a user role.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: 'عقارات الأمين',
  description: 'صلاحيات وظائف تطبيق عقارات الأمين',
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  permissionFlagUniversalIdentifiers: [SystemPermissionFlag.DATA_MODEL, SystemPermissionFlag.LAYOUTS],
});
