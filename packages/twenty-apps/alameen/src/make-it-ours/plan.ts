import { type FieldState, type ObjectState, STANDARD } from 'src/make-it-ours/state';

// What the metadata API tells us about a workspace, reduced to what the plan compares.
export type SnapshotField = { id: string; universalIdentifier: string; isActive: boolean; label: string };
export type SnapshotObject = {
  id: string;
  universalIdentifier: string;
  applicationId: string;
  isActive: boolean;
  labelSingular: string;
  labelPlural: string;
  icon: string | null;
  fields: SnapshotField[];
};
// A card on a record page of the object objectMetadataId; fieldMetadataId is set for a FIELD card.
export type SnapshotWidget = {
  id: string;
  applicationId: string;
  objectMetadataId: string;
  type: string;
  fieldMetadataId: string | null;
};
// A workspace-level menu item (a person's own favourites are not read).
export type SnapshotMenuItem = {
  id: string;
  type: string;
  applicationId: string;
  targetObjectMetadataId: string | null;
  folderId: string | null;
};
export type Snapshot = { objects: SnapshotObject[]; widgets: SnapshotWidget[]; menu: SnapshotMenuItem[] };

export type Wanted = {
  objects: readonly ObjectState[];
  fields: readonly FieldState[];
  cards: { fields: readonly string[]; fieldsCardsOf: readonly string[] };
  menuRemovedObjects: readonly string[];
};

export type Write =
  | { kind: 'object'; id: string; update: Partial<Omit<ObjectState, 'object'>> }
  | { kind: 'field'; id: string; update: Partial<Omit<FieldState, 'field'>> }
  | { kind: 'removeCard'; id: string }
  | { kind: 'removeMenuItem'; id: string };

// The properties of `wanted` whose value differs from `current`.
const differences = <T extends Record<string, unknown>>(wanted: T, current: Record<string, unknown>): Partial<T> =>
  Object.fromEntries(Object.entries(wanted).filter(([key, value]) => current[key] !== value)) as Partial<T>;

const changed = <T extends Record<string, unknown>>(current: { id: string } | undefined, props: T) => {
  const update = current ? differences(props, current) : {};
  return current && Object.keys(update).length > 0 ? [{ id: current.id, update }] : [];
};

// The writes that bring the snapshot to the wanted state, and none for a target the workspace lacks.
// Objects come first, so Opportunity is off before its relation fields. Only cards and menu items of
// Twenty's own (Standard) app are touched.
export const plan = (snapshot: Snapshot, wanted: Wanted): Write[] => {
  const objectByUid = new Map(snapshot.objects.map((o) => [o.universalIdentifier, o]));
  const fieldByUid = new Map(snapshot.objects.flatMap((o) => o.fields.map((f) => [f.universalIdentifier, f])));
  // Twenty's own (Standard) app is the owner of Company.
  const standardApp = objectByUid.get(STANDARD.company.object)?.applicationId;
  const ids = <T extends { id: string }>(uids: readonly string[], byUid: Map<string, T>) =>
    new Set(uids.flatMap((uid) => byUid.get(uid)?.id ?? []));
  const fieldIds = ids(wanted.cards.fields, fieldByUid);
  const objectIds = ids(wanted.cards.fieldsCardsOf, objectByUid);
  const removedTargets = ids(wanted.menuRemovedObjects, objectByUid);
  const standardMenu = snapshot.menu.filter((m) => m.applicationId === standardApp);
  const opensRemoved = (m: SnapshotMenuItem) => m.type !== 'FOLDER' && removedTargets.has(m.targetObjectMetadataId ?? '');
  const removedFolders = new Set(
    standardMenu
      .filter((f) => f.type === 'FOLDER')
      .filter((f) => {
        const items = snapshot.menu.filter((m) => m.folderId === f.id);
        return items.length > 0 && items.every(opensRemoved);
      })
      .map((f) => f.id),
  );
  // Removing a folder removes its items, so those are not removed one by one.
  const menuToRemove = standardMenu.filter((m) => removedFolders.has(m.id) || (opensRemoved(m) && !removedFolders.has(m.folderId ?? '')));
  const cardsToRemove = snapshot.widgets.filter(
    (w) =>
      w.applicationId === standardApp &&
      ((w.type === 'FIELD' && fieldIds.has(w.fieldMetadataId ?? '')) || (w.type === 'FIELDS' && objectIds.has(w.objectMetadataId))),
  );

  return [
    ...wanted.objects.flatMap(({ object, ...props }) =>
      changed(objectByUid.get(object), props).map((w): Write => ({ kind: 'object', ...w })),
    ),
    ...wanted.fields.flatMap(({ field, ...props }) =>
      changed(fieldByUid.get(field), props).map((w): Write => ({ kind: 'field', ...w })),
    ),
    ...cardsToRemove.map((w): Write => ({ kind: 'removeCard', id: w.id })),
    ...menuToRemove.map((m): Write => ({ kind: 'removeMenuItem', id: m.id })),
  ];
};
