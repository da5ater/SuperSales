import { LISTING, LISTING_B9, LISTING_QUESTION as Q, MEDIA, OPS_SWITCH, PROPERTY, VIEWING } from 'src/ids';
import { STANDARD } from 'src/make-it-ours/state';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';

export const canReviewQuestions = (viewer: ViewerAccess) =>
  mayRead(viewer, [LISTING.object, Q.object, PROPERTY.object, MEDIA.object, OPS_SWITCH.object]) &&
  [Q.field.listing, Q.field.question, Q.field.askedBy, Q.field.answer, Q.field.reviewState, Q.field.answerApproval].every((f) => viewer.canReadField(Q.object, f)) &&
  [LISTING_B9.limitedReplies, LISTING.field.property, LISTING.field.installmentYears].every((f) => viewer.canReadField(LISTING.object, f)) &&
  viewer.canReadField(PROPERTY.object, PROPERTY.field.propertyType) && viewer.canUpdateField(Q.object, Q.field.reviewState);

export const canReadQuestionBuyers = (viewer: ViewerAccess) => mayRead(viewer, [VIEWING.object, STANDARD.person.object]) &&
  [VIEWING.field.name, VIEWING.field.buyer, VIEWING.field.property, VIEWING.field.listing, VIEWING.field.status].every((f) => viewer.canReadField(VIEWING.object, f));

export const completedVisit = (
  visit: { listingId: string | null; buyerId: string | null; propertyId: string | null; status: string },
  listing: { id: string; propertyId: string | null },
) => visit.listingId === listing.id && visit.status === 'DONE' && !!visit.buyerId && !!listing.propertyId && visit.propertyId === listing.propertyId;
