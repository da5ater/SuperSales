import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { type ViewerAccess } from 'src/roles/viewer';

// #82: which decisions a person sees and may answer, from their role (src/roles/viewer.ts) and what each type
// declares it reads and writes (DecisionSpec.access).

// A type's read runs with the caller's role and selects its money fields too, so an unreadable one hides the type.
export const maySeeType = (viewer: ViewerAccess, { access, visibleTo }: DecisionSpec) =>
  (!visibleTo || visibleTo(viewer)) &&
  access.objects.every((object) => viewer.canRead(object)) &&
  [...access.fields, ...access.money].every(({ object, field }) => viewer.canReadField(object, field));

export const maySeeItem = (viewer: ViewerAccess, spec: DecisionSpec, item: DecisionItem) =>
  maySeeType(viewer, spec) && (item.objects ?? []).every((object) => viewer.canRead(object));

export const mayApprove = (viewer: ViewerAccess, { access, approve }: DecisionSpec, item: DecisionItem) =>
  [...access.objects, ...(item.objects ?? [])].every((object) => viewer.canUpdate(object)) &&
  (approve?.fields ?? []).every(({ object, field }) => viewer.canUpdateField(object, field));
