// Vivia's decisions (#85 slice 2): a live listing she cannot answer from yet. The queue reads the listing's
// stored checklist (viviaReady, viviaMissing, kept current by the readiness triggers), never Vivia's events.
import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { about, toPrice } from 'src/command-center/crm/labels';
import { LISTING, LISTING_QUESTION as QUESTION, PROPERTY } from 'src/ids';
import { type Money } from 'src/jobs/api';
import { canReadQuestionBuyers, canReviewQuestions, completedVisit } from 'src/vivia/question-visibility';
import { appliesToProperty, prompts, topicOf } from 'src/vivia/answer';
import { progressText } from 'src/vivia/checklist';
import { READINESS_ITEMS, readinessItems } from 'src/vivia/readiness';

const LABEL: Record<string, string> = Object.fromEntries(READINESS_ITEMS);

type TypedListing = { property?: { propertyType: string } | null };
type NotReadyListing = TypedListing & { id: string; name: string | null; askingPrice: Money; listedAt: string | null; viviaProgress: number | null; viviaMissing: string[] | null; viviaCheckedAt: string | null };

type Visit = { id: string; buyerId: string; listingId: string; status: string; propertyId: string };
type Question = { id: string; updatedAt: string; askedAt: string; question: string | null; answer: string | null; reviewState?: string | null;
  listing: TypedListing & { id: string; propertyId: string; status: string; name: string | null } | null };
type Waiter = { resolvedAt?: string; viewingId?: string; person?: string };

const pending = (row: Question): Waiter[] => {
  if (!row.reviewState) return row.answer?.trim() ? [] : [{}];
  try {
    const waiters = JSON.parse(row.reviewState)?.waiters;
    if (!Array.isArray(waiters)) return [];
    if (!waiters.length) return row.answer?.trim() ? [] : [{}];
    return waiters.filter((w) => w && typeof w === 'object' && !w.resolvedAt);
  } catch {
    return [];
  }
};

export const VIVIA_DECISIONS: Record<'listing.notReady' | 'listing.question', DecisionSpec> = {
  'listing.question': {
    label: 'سؤال مستني متابعة',
    visibleTo: (viewer) => canReviewQuestions(viewer) && canReadQuestionBuyers(viewer),
    urgency: 2,
    access: {
      objects: [LISTING.object, QUESTION.object],
      fields: [
        ...[QUESTION.field.question, QUESTION.field.listing, QUESTION.field.answer, QUESTION.field.askedAt]
          .map((field) => ({ object: QUESTION.object, field })),
        ...[LISTING.field.name, LISTING.field.status].map((field) => ({ object: LISTING.object, field })),
      ],
      money: [],
    },
    approve: null,
    read: async (api) => {
      // Project the topic only. Conversation text and buyer identity stay behind
      // the checklist's separate review and completed-visit permission checks.
      const rows = await api.readAll<Question>(
        'listingQuestions', 'id updatedAt askedAt question answer reviewState listing { id deletedAt propertyId property { propertyType } status name }',
      );
      const topics = rows.map((row) => ({ row, waiters: pending(row) }));
      const ids = new Set(topics.flatMap(({ waiters }) => waiters.flatMap((w) => typeof w.viewingId === 'string' && /^[0-9a-f-]{36}$/i.test(w.viewingId) ? [w.viewingId] : [])));
      const visits = ids.size ? await api.readWhereIn<Visit>('viewings', 'id buyerId listingId status propertyId', 'id', [...ids]) : [];
      return topics.flatMap(({ row, waiters }): DecisionItem[] => {
        const listing = row.listing;
        if (!listing || !['AVAILABLE', 'UNCONFIRMED'].includes(listing.status) || !row.question?.trim()) return [];
        const open = waiters.some((w) => !w.viewingId ||
          visits.some((visit) => visit.id === w.viewingId && visit.buyerId === w.person && completedVisit(visit, listing)));
        if (!open) return [];
        const topic = topicOf(row.question);
        if (topic && !appliesToProperty(topic, listing.property?.propertyType)) return [];
        return [{
          recordId: row.id, version: row.updatedAt, dueAt: row.askedAt,
          line: about('سؤال عن عرض', listing.name ?? ''),
          detail: topic ? prompts[topic] : 'راجع تفاصيل السؤال في العرض', money: { amount: null, currency: null },
          open: { subject: 'listing', id: listing.id },
        }];
      });
    },
  },
  'listing.notReady': {
    label: 'عرض مش جاهز لفيفيا',
    urgency: 1,
    access: { objects: [LISTING.object, PROPERTY.object], fields: [
      { object: LISTING.object, field: LISTING.field.property },
      { object: PROPERTY.object, field: PROPERTY.field.propertyType },
    ], money: [{ object: LISTING.object, field: LISTING.field.askingPrice }] },
    // There is nothing to approve: the checklist closes when the missing items are filled in (Edit opens the
    // listing), and the readiness triggers then flip viviaReady. A button that only said "done" would hide
    // a listing that is still not ready, so this type has no approve.
    approve: null,
    read: async (api) => {
      const listings = await api.readAll<NotReadyListing>(
        'listings',
        'id name listedAt property { propertyType } viviaMissing viviaProgress viviaCheckedAt askingPrice { amountMicros currencyCode }',
        '{ status: { in: [AVAILABLE, UNCONFIRMED] }, viviaReady: { eq: false } }',
      );
      return listings.map((listing): DecisionItem => {
        const applicable: readonly string[] = readinessItems(listing.property?.propertyType, !!listing.property);
        const missing = (listing.viviaMissing ?? []).filter((item) => applicable.includes(item));
        return {
          recordId: listing.id,
          // The checklist is the item: a skip holds until what is missing changes. An unchecked listing needs a
          // version that is not empty: Twenty stores '' as null, and a skip would never match it.
          version: [...missing].sort().join(',') || 'unchecked',
          line: about('عرض مش جاهز لفيفيا', listing.name ?? ''),
          detail: [progressText(listing.viviaProgress, missing, false, listing.property?.propertyType), ...missing.map((item) => LABEL[item] ?? item), ...(listing.viviaCheckedAt ? [new Date(listing.viviaCheckedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })] : [])].join(' · '),
          money: toPrice(listing.askingPrice),
          dueAt: null,
          open: { subject: 'listing', id: listing.id },
        };
      });
    },
  },
};
