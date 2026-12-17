import { type STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { APP_OBJECTS, AREA, LISTING, PERSON, PERSON_B60, PERSON_B73, PROPERTY, VIEWING, WISH } from 'src/ids';
import { STANDARD } from 'src/make-it-ours/state';

// #82: what each seat of the team may do, one row per object. Mohamed keeps Twenty's built-in Admin role, so he
// has no seat here. Outreach and content become one more Seat later; typecheck then asks for their column in
// every row.
export type Seat = 'salesperson' | 'partner';
export const SEATS: readonly Seat[] = ['salesperson', 'partner'];

// No seat trashes or destroys records in v1: only an Admin does.
export type ObjectAccess = 'none' | 'read' | 'edit';

export type AppObjectKey = keyof typeof APP_OBJECTS;
export type StandardObjectKey = keyof typeof STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS;
export type SeatAccess = Record<Seat, ObjectAccess>;

const both = (access: ObjectAccess): SeatAccess => ({ salesperson: access, partner: access });

export const APP_OBJECT_ACCESS: Record<AppObjectKey, SeatAccess> = {
  listing: both('edit'),
  property: both('edit'),
  wish: both('edit'),
  wishArea: both('edit'),
  match: both('edit'),
  call: both('edit'),
  viewing: both('edit'),
  listingSeen: both('edit'),
  // شغال دلوقتي on اليوم: its stream needs read; the routes write as the app (any signed-in member may press أوقف).
  jobRun: both('read'),
  // صحة الأقسام on اليوم: its stream needs read; the switch route writes (any signed-in member may flip, as may stop).
  opsSwitch: both('read'),
  area: both('edit'),
  media: both('edit'),
  listingQuestion: both('edit'),
  proposal: both('edit'),
  // Every file sent to a person, Vivia's and the outreach side's log: no record page either seat uses needs it.
  mediaSend: both('none'),
  deal: { salesperson: 'none', partner: 'edit' },
  dealPayment: { salesperson: 'none', partner: 'edit' },
  dealVariable: { salesperson: 'none', partner: 'edit' },
  variable: both('read'),
  callVariable: both('read'),
  // الأحداث carries price changes. The queue reads the marks as the caller; only a seat that edits them may skip.
  opsEvent: { salesperson: 'none', partner: 'read' },
  decisionMark: { salesperson: 'read', partner: 'edit' },
  // A buyer's request in a Facebook group is a lead he answers within two hours (B15); the groups are read-only.
  groupPost: both('edit'),
  group: both('read'),
  // The split agreed with a partner office is our fee.
  listingShare: { salesperson: 'none', partner: 'edit' },
  // The market and the Facebook posts are Mohamed's.
  sighting: both('none'),
  post: both('none'),
  postStat: both('none'),
};

// 'system': the role gets no row for it. Twenty lets every role read the workspace members, gives workflow records
// only to the WORKFLOWS flag (no seat has it) and every right on an object it marks isSystem
// (create-standard-flat-object-metadata.util.ts, workspace-roles-permissions-cache.service.ts), whatever a row says.
export const STANDARD_OBJECT_ACCESS: Record<StandardObjectKey, SeatAccess | 'system'> = {
  person: both('edit'),
  company: both('edit'),
  note: both('edit'),
  task: both('edit'),
  dashboard: both('none'),
  opportunity: both('none'),
  attachment: 'system',
  blocklist: 'system',
  calendarChannelEventAssociation: 'system',
  calendarEventParticipant: 'system',
  calendarEvent: 'system',
  messageChannelMessageAssociation: 'system',
  messageChannelMessageAssociationMessageFolder: 'system',
  messageParticipant: 'system',
  messageThread: 'system',
  message: 'system',
  noteTarget: 'system',
  taskTarget: 'system',
  timelineActivity: 'system',
  workflow: 'system',
  workflowAutomatedTrigger: 'system',
  workflowRun: 'system',
  workflowVersion: 'system',
  workspaceMember: 'system',
};

export type FieldRef = { object: string; field: string };

// A literal, not the twenty-sdk constant: the build stubs twenty-sdk/define in logic functions, and the person
// merge job reads this list at run time.
const PERSON_OBJECT = STANDARD.person.object;

// Fields a seat can neither read nor write, on objects it can read. Twenty applies these everywhere it reads a
// record for that role: select, filter, sort, group by and aggregate.
export const RESTRICTED_FIELDS: Record<Seat, readonly FieldRef[]> = {
  // The owner's side of the money and our fee. A field restriction holds on every listing (a role cannot see only
  // the listings he brought in), so he never sees the bottom price.
  salesperson: [
    { object: LISTING.object, field: LISTING.field.bottomPrice },
    { object: LISTING.object, field: LISTING.field.netPriceToSeller },
    { object: LISTING.object, field: LISTING.field.priceDropPlan },
    { object: LISTING.object, field: LISTING.field.askingGapPercent },
    { object: LISTING.object, field: LISTING.field.feePaperSignedAt },
    { object: PROPERTY.object, field: PROPERTY.field.ourEstimate },
    { object: PROPERTY.object, field: PROPERTY.field.ourEstimateAt },
    { object: PROPERTY.object, field: PROPERTY.field.marketEstimate },
    { object: AREA.object, field: AREA.field.medianPricePerM2 },
    { object: PERSON_OBJECT, field: PERSON.priceWanted },
    { object: PERSON_OBJECT, field: PERSON_B73.realtorSharePercent },
  ],
  partner: [],
};

// The موثّق badge's fields on a listing (#114): our visit (time and photo), Mohamed's approval of it, and the end
// date. A seat that must not see them at all (one Vivia's privacy rules bind) restricts the whole list.
export const TRUST_FIELDS: readonly FieldRef[] = (['visitPhoto', 'visitedAt', 'visitApprovedAt', 'visitApprovedFor', 'trustedUntil'] as const).map(
  (name) => ({ object: LISTING.object, field: LISTING.field[name] }),
);

// Fields a seat may read but not write (#114): Mohamed's own approval of a visit photo, and the موثّق badge's end
// date, which only the trust job writes. Twenty takes a field permission only as a restriction, so these rows set
// canUpdate false and leave canRead unset (src/roles/build-role.ts). A seat whose RESTRICTED_FIELDS already hide
// them takes none here.
const TRUST_READ_ONLY: readonly FieldRef[] = [
  { object: LISTING.object, field: LISTING.field.visitApprovedAt },
  { object: LISTING.object, field: LISTING.field.visitApprovedFor },
  { object: LISTING.object, field: LISTING.field.trustedUntil },
];
export const READ_ONLY_FIELDS: Record<Seat, readonly FieldRef[]> = {
  salesperson: TRUST_READ_ONLY,
  partner: TRUST_READ_ONLY,
};

// Money-looking fields the salesperson may read, each with why (src/__tests__/manifest.spec.ts makes every
// other one restricted).
export const SALESPERSON_MAY_SEE: readonly (FieldRef & { why: string })[] = [
  { object: LISTING.object, field: LISTING.field.askingPrice, why: 'the price he quotes to buyers' },
  { object: LISTING.object, field: LISTING.field.downPaymentPercent, why: 'the payment terms he quotes' },
  { object: PROPERTY.object, field: PROPERTY.field.monthlyRent, why: 'the current rent he tells an investor buyer' },
  { object: PROPERTY.object, field: PROPERTY.field.landShareM2, why: 'a land share in square metres, not money' },
  { object: WISH.object, field: WISH.field.budgetMin, why: "the buyer's budget, which he matches listings to" },
  { object: WISH.object, field: WISH.field.budgetMax, why: "the buyer's budget, which he matches listings to" },
  { object: WISH.object, field: WISH.field.downPaymentMax, why: "the buyer's budget, which he matches listings to" },
  { object: PERSON_OBJECT, field: PERSON_B60.downPaymentAffordable, why: 'what the buyer can put down, for the same matching' },
  { object: VIEWING.object, field: VIEWING.field.feeAgreedAt, why: 'whether the fee is settled before he books (#69)' },
  { object: VIEWING.object, field: VIEWING.field.feePercent, why: "the buyer's viewing fee, which he agrees before booking (#69); not the owner's money" },
  { object: VIEWING.object, field: VIEWING.field.viewingFee, why: "the buyer's viewing fee, which he agrees before booking (#69); not the owner's money" },
];
