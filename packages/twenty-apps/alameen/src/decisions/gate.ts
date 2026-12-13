import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { type ViewerAccess } from 'src/roles/viewer';

// #82: which decisions a person sees and may answer, from their role (src/roles/viewer.ts) and what each type
// declares it reads and writes (DecisionSpec.access).

export const maySeeType = (viewer: ViewerAccess, { access }: DecisionSpec) =>
  access.objects.every((object) => viewer.canRead(object)) && access.fields.every(({ object, field }) => viewer.canReadField(object, field));

export const maySeeItem = (viewer: ViewerAccess, spec: DecisionSpec, item: DecisionItem) =>
  maySeeType(viewer, spec) && (item.objects ?? []).every((object) => viewer.canRead(object));

export const mayApprove = (viewer: ViewerAccess, { access }: DecisionSpec, item: DecisionItem) =>
  [...access.objects, ...(item.objects ?? [])].every((object) => viewer.canUpdate(object));

// Money from a field the person may not read is blanked, so neither the amount nor the rank it gives shows it.
export const withVisibleMoney = (viewer: ViewerAccess, { access }: DecisionSpec, item: DecisionItem): DecisionItem =>
  access.money.every(({ object, field }) => viewer.canReadField(object, field)) ? item : { ...item, money: { amount: null, currency: null } };
