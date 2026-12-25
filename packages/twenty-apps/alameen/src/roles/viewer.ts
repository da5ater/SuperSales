import { type createApi } from 'src/jobs/api';
import { type FieldRef } from 'src/roles/access';

// #82: what the person calling one of the app's routes (/s/*) may read and write. A route's token names the caller
// (logic-function-executor.service.ts mints it with their userId and userWorkspaceId), and Twenty runs its reads
// and writes with the caller's own role (workspace-auth-context.middleware.ts takes the user before the app), so a
// read of anything the role can't see fails the whole request. Each route asks this first and leaves out what the
// caller can't read, so a salesperson gets a smaller answer, not an error. currentUser with the same token answers
// that role (user.resolver.ts currentUser).
export type ViewerAccess = {
  locale?: string;
  canUploadFiles?: boolean;
  canRead: (object: string) => boolean;
  canSoftDelete?: (object: string) => boolean;
  canUpdate: (object: string) => boolean;
  canReadField: (object: string, field: string) => boolean;
  // Update on the object and no field rule taking it away (#114: Mohamed alone approves a visit).
  canUpdateField: (object: string, field: string) => boolean;
};

export const NO_ACCESS: ViewerAccess = { canRead: () => false, canUpdate: () => false, canReadField: () => false, canUpdateField: () => false };

export const VIEWER_QUERY = `{
  currentUser { workspaceMember { locale } currentUserWorkspace { permissionFlags objectsPermissions { objectMetadataId canReadObjectRecords canUpdateObjectRecords canSoftDeleteObjectRecords restrictedFields } } }
  objects(paging: { first: 1000 }, filter: {}) { edges { node { id universalIdentifier fieldsList { id universalIdentifier } } } }
}`;

type Permission = { canSoftDeleteObjectRecords?: boolean | null; objectMetadataId: string; canReadObjectRecords: boolean | null; canUpdateObjectRecords: boolean | null; restrictedFields: unknown };
type ObjectNode = { id: string; universalIdentifier: string | null; fieldsList: { id: string; universalIdentifier: string | null }[] };
export type ViewerData = {
  currentUser: { workspaceMember?: { locale: string | null } | null; currentUserWorkspace: { permissionFlags?: unknown; objectsPermissions: Permission[] | null } | null } | null;
  objects: { edges: { node: ObjectNode }[] };
};

type Entry = { softDelete: boolean; read: boolean; update: boolean; hiddenFields: Set<string>; lockedFields: Set<string>; unknownHidden: boolean; unknownLocked: boolean };

// The caller's rights by universal id. Anything missing or malformed reads as no access: an object the answer
// does not list, a field restriction whose field it cannot name (that object's fields all read as hidden, or as
// locked for a write restriction).
export const toViewerAccess = (data: ViewerData | null | undefined): ViewerAccess => {
  const flags = data?.currentUser?.currentUserWorkspace?.permissionFlags;
  const permissions = data?.currentUser?.currentUserWorkspace?.objectsPermissions;
  const nodes = data?.objects?.edges;
  if (!Array.isArray(permissions) || !Array.isArray(nodes)) return NO_ACCESS;
  const objectById = new Map(nodes.map(({ node }) => [node.id, node]));
  const entries = new Map<string, Entry>();

  for (const permission of permissions) {
    const object = objectById.get(permission.objectMetadataId);
    if (!object?.universalIdentifier) continue;
    const fieldUid = new Map((object.fieldsList ?? []).map((field) => [field.id, field.universalIdentifier]));
    const entry: Entry = {
      read: permission.canReadObjectRecords === true,
      softDelete: permission.canSoftDeleteObjectRecords === true,
      update: permission.canUpdateObjectRecords === true,
      hiddenFields: new Set(),
      lockedFields: new Set(),
      unknownHidden: false,
      unknownLocked: false,
    };
    const restricted = permission.restrictedFields;
    if (restricted !== null && restricted !== undefined && typeof restricted !== 'object') {
      entry.unknownHidden = true;
      entry.unknownLocked = true;
    }
    for (const [fieldId, rule] of Object.entries((restricted ?? {}) as Record<string, { canRead?: boolean | null; canUpdate?: boolean | null } | null>)) {
      const uid = fieldUid.get(fieldId);
      if (rule?.canRead === false) {
        if (uid) entry.hiddenFields.add(uid);
        else entry.unknownHidden = true;
      }
      // A field Twenty lists is restricted somehow: only a rule that plainly leaves update alone keeps it writable.
      const leavesUpdate =
        rule !== null && typeof rule === 'object' && rule.canRead !== false && (rule.canUpdate === true || rule.canUpdate === null || rule.canUpdate === undefined);
      if (!leavesUpdate) {
        if (uid) entry.lockedFields.add(uid);
        else entry.unknownLocked = true;
      }
    }
    entries.set(object.universalIdentifier, entry);
  }

  return {
    locale: data?.currentUser?.workspaceMember?.locale ?? undefined,
    canUploadFiles: Array.isArray(flags) && flags.includes('UPLOAD_FILE'),
    canRead: (object) => entries.get(object)?.read === true,
    canSoftDelete: (object) => entries.get(object)?.softDelete === true,
    canUpdate: (object) => entries.get(object)?.update === true,
    canReadField: (object, field) => {
      const entry = entries.get(object);
      return entry?.read === true && !entry.unknownHidden && !entry.hiddenFields.has(field);
    },
    canUpdateField: (object, field) => {
      const entry = entries.get(object);
      return entry?.update === true && !entry.unknownLocked && !entry.lockedFields.has(field);
    },
  };
};

// Whether the person may read every one of `objects` and `fields`: what a route checks before it answers.
export const mayRead = (viewer: ViewerAccess, objects: readonly string[], fields: readonly FieldRef[] = []) =>
  objects.every((object) => viewer.canRead(object)) && fields.every(({ object, field }) => viewer.canReadField(object, field));

// The userWorkspaceId inside the route's token, null when it names none (a cron run, an API key): such a caller
// has no role to ask about.
export const userWorkspaceIdOfToken = (token: string | undefined): string | null => {
  try {
    const payload = JSON.parse(Buffer.from(token?.split('.')[1] ?? '', 'base64url').toString('utf8')) as { userWorkspaceId?: unknown };
    return typeof payload.userWorkspaceId === 'string' && payload.userWorkspaceId ? payload.userWorkspaceId : null;
  } catch {
    return null;
  }
};

// Fails closed: no caller in the token, or any error asking, means no access.
export const readViewerAccess = async (api: ReturnType<typeof createApi>, token = process.env.TWENTY_APP_ACCESS_TOKEN): Promise<ViewerAccess> => {
  if (!userWorkspaceIdOfToken(token)) return NO_ACCESS;
  try {
    return toViewerAccess(await api.metadata<ViewerData>(VIEWER_QUERY));
  } catch {
    return NO_ACCESS;
  }
};
