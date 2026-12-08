import { defineApplicationRole, SystemPermissionFlag } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { STANDARD } from 'src/make-it-ours/state';

const DEFAULT_ROLE_UNIVERSAL_IDENTIFIER = uid('role.default');

// The role the app's own logic functions run with. The jobs read and write records. make-it-ours
// changes Twenty's own objects and fields (DATA_MODEL) and its record-page cards and menu items
// (LAYOUTS): those two flags, not canUpdateAllSettings, which would also grant roles, API keys, security
// and billing. VIEWS would not help: Twenty checks view writes against a user or API key, never an app.
// Soft delete only on the four objects whose sample records make-it-ours moves to the trash on a new
// workspace (src/make-it-ours/prefill.ts); never a destroy. Twenty's sample workflow is the one exception:
// workflow records ignore per-object permissions and follow the WORKFLOWS flag alone
// (workspace-roles-permissions-cache.service.ts:145-160), so turning that workflow off needs WORKFLOWS.
// Nothing here is a user role.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: 'عقارات الأمين',
  description: 'صلاحيات وظائف تطبيق عقارات الأمين',
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  objectPermissions: [STANDARD.company, STANDARD.person, STANDARD.opportunity, STANDARD.dashboard].map(
    ({ object }) => ({ objectUniversalIdentifier: object, canSoftDeleteObjectRecords: true }),
  ),
  permissionFlagUniversalIdentifiers: [SystemPermissionFlag.DATA_MODEL, SystemPermissionFlag.LAYOUTS, SystemPermissionFlag.WORKFLOWS],
});
