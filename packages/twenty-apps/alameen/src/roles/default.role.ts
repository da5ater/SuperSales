import { defineApplicationRole, SystemPermissionFlag } from 'twenty-sdk/define';

import { DECISION_MARK, JOB_RUN, LISTING_SEEN, MATCH, MEDIA, OPS_SWITCH, uid } from 'src/ids';
import { STANDARD } from 'src/make-it-ours/state';

const DEFAULT_ROLE_UNIVERSAL_IDENTIFIER = uid('role.default');

// The role the app's own logic functions run with. The jobs read and write records. make-it-ours
// changes Twenty's own objects and fields (DATA_MODEL) and its record-page cards and menu items
// (LAYOUTS): those two flags, not canUpdateAllSettings, which would also grant roles, API keys, security
// and billing. VIEWS would not help: Twenty checks view writes against a user or API key, never an app.
// Soft delete only on the four objects whose sample records make-it-ours moves to the trash on a new
// workspace (src/make-it-ours/prefill.ts), on Match, which the match jobs take back out of the trash
// as dismissed (restore needs it), on DecisionMark, ListingSeen, JobRun and OpsSwitch (a write over a row someone trashed restores it first), and on Media. Destroy on Media only: the media-file function
// destroys a duplicate upload, because only a destroy deletes its stored file (a trash keeps it), and restores
// a trashed original. UPLOAD_FILE lets that function store a photo's thumbnail. No WORKFLOWS: workflow records follow that flag
// alone (workspace-roles-permissions-cache.service.ts:145-160), so it would let the app edit every workflow;
// alameen/dev/app.sh trashes Twenty's sample workflow instead. Nothing here is a user role.
export default defineApplicationRole({
  universalIdentifier: DEFAULT_ROLE_UNIVERSAL_IDENTIFIER,
  label: 'عقارات الأمين',
  description: 'صلاحيات وظائف تطبيق عقارات الأمين',
  canReadAllObjectRecords: true,
  canUpdateAllObjectRecords: true,
  canSoftDeleteAllObjectRecords: false,
  canDestroyAllObjectRecords: false,
  // Twenty makes an app role assignable to everyone unless it says otherwise; this one is for the app's functions only.
  canBeAssignedToUsers: false,
  canBeAssignedToAgents: false,
  canBeAssignedToApiKeys: false,
  objectPermissions: [
    ...[STANDARD.company, STANDARD.person, STANDARD.opportunity, STANDARD.dashboard, MATCH, DECISION_MARK, LISTING_SEEN, JOB_RUN, OPS_SWITCH].map(({ object }) => ({
      objectUniversalIdentifier: object,
      canSoftDeleteObjectRecords: true,
    })),
    { objectUniversalIdentifier: MEDIA.object, canSoftDeleteObjectRecords: true, canDestroyObjectRecords: true },
  ],
  permissionFlagUniversalIdentifiers: [SystemPermissionFlag.DATA_MODEL, SystemPermissionFlag.LAYOUTS, SystemPermissionFlag.UPLOAD_FILE],
});
