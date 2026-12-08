import { type FieldState, type ObjectState } from 'src/make-it-ours/state';

// What the metadata API tells us about a workspace, reduced to what the plan compares.
export type SnapshotField = { id: string; universalIdentifier: string; isActive: boolean; label: string };
export type SnapshotObject = {
  id: string;
  universalIdentifier: string;
  isActive: boolean;
  labelSingular: string;
  labelPlural: string;
  icon: string | null;
  fields: SnapshotField[];
};

export type Write =
  | { kind: 'object'; id: string; update: Partial<Omit<ObjectState, 'object'>> }
  | { kind: 'field'; id: string; update: Partial<Omit<FieldState, 'field'>> };

// The properties of `wanted` whose value differs from `current`.
const differences = <T extends Record<string, unknown>>(wanted: T, current: Record<string, unknown>): Partial<T> =>
  Object.fromEntries(Object.entries(wanted).filter(([key, value]) => current[key] !== value)) as Partial<T>;

// The writes that bring the snapshot to the wanted state: one per object or field that differs, and none
// for a target the workspace lacks. Objects come first, so Opportunity is off before its relation fields.
export const planMetadata = (
  objects: readonly SnapshotObject[],
  wanted: { objects: readonly ObjectState[]; fields: readonly FieldState[] },
): Write[] => {
  const objectByUid = new Map(objects.map((o) => [o.universalIdentifier, o]));
  const fieldByUid = new Map(objects.flatMap((o) => o.fields.map((f) => [f.universalIdentifier, f])));

  const objectWrites = wanted.objects.flatMap(({ object, ...props }): Write[] => {
    const current = objectByUid.get(object);
    const update = current ? differences(props, current) : {};
    return current && Object.keys(update).length > 0 ? [{ kind: 'object', id: current.id, update }] : [];
  });
  const fieldWrites = wanted.fields.flatMap(({ field, ...props }): Write[] => {
    const current = fieldByUid.get(field);
    const update = current ? differences(props, current) : {};
    return current && Object.keys(update).length > 0 ? [{ kind: 'field', id: current.id, update }] : [];
  });

  return [...objectWrites, ...fieldWrites];
};
