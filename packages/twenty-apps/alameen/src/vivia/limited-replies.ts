import { allowsInbound, type InboundPolicy } from 'src/vivia/offer-reply-policy';
import { typeFacts } from 'src/fields/type-facts';
import { switchesCovering } from 'src/command-center/jobs';
import { vivia } from 'src/command-center/modules/vivia.module';
import { LISTING, LISTING_B9, MEDIA, OPS_SWITCH, PROPERTY } from 'src/ids';
import { mayRead, type ViewerAccess } from 'src/roles/viewer';
import { type createApi } from 'src/jobs/api';
import { offSwitch } from 'src/running/track';
import { type Listing, validFact } from 'src/vivia/checklist';
import { buildViviaContext, VIVIA_MEDIA_FILTER, type QuestionRow, type ViviaInput } from 'src/vivia/context';
import { type MediaRow } from 'src/vivia/media';

export type { InboundPolicy } from 'src/vivia/offer-reply-policy';

type Permission = Pick<Listing, 'id' | 'limitedReplies' | 'propertyId'>;
type Source = Permission & ViviaInput['listing'] & { property: ViviaInput['property'] };
type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'gql'>;

export const repliesEnabled = ({ id, propertyId, limitedReplies }: Permission) => {
  const prefix = `on:${id}:${propertyId}:`;
  return !!propertyId && !!limitedReplies?.startsWith(prefix) &&
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(limitedReplies.slice(prefix.length));
};

// Twenty returns a null nested area unless the property selection includes deletedAt.
const query = `query LimitedReplyFacts($id: UUID!) {
  listing(filter: { id: { eq: $id } }) {
    id limitedReplies propertyId status installmentYears lastConfirmedAt askingPrice { amountMicros currencyCode }
    property { id deletedAt propertyType area { name } floor rooms sizeM2 finishing licenceStatus }
  }
  listingQuestions(first: 200, filter: { listingId: { eq: $id }, answerApproval: { is: NOT_NULL } }) {
    edges { node { id listingId question answer answerApproval } }
  }
  medias(first: 200, filter: { listingId: { eq: $id }${VIVIA_MEDIA_FILTER}, kind: { eq: VIDEO }, stage: { in: [EDITED, PUBLISHED] } }) {
    edges { node { id listingId visibility kind stage shot checksum deletedAt file { fileId } } }
  }
}`;

type Preview = { viewer: ViewerAccess; revision: string | null };
type Policy = (() => Promise<InboundPolicy>) | Preview;

const eligible = async (policy: Policy) => {
  if (typeof policy === 'function') return allowsInbound(await policy());
  const { viewer } = policy;
  return mayRead(viewer, [LISTING.object, PROPERTY.object, MEDIA.object, OPS_SWITCH.object]) &&
    viewer.canReadField(LISTING.object, LISTING_B9.limitedReplies) &&
    viewer.canUpdateField(LISTING.object, LISTING_B9.limitedReplies) &&
    viewer.canReadField(PROPERTY.object, PROPERTY.field.propertyType) &&
    viewer.canReadField(PROPERTY.object, PROPERTY.field.sizeM2) && viewer.canReadField(PROPERTY.object, PROPERTY.field.floor);
};

export const limitedReplyFacts = async (
  api: Api, listingId: string, policy: Policy, clock = () => new Date(),
) => {
  if (!await eligible(policy)) return null;
  const filter = `{ id: { eq: ${JSON.stringify(listingId)} } }`;
  const [grant] = await api.readAll<Permission>('listings', 'id limitedReplies propertyId', filter);
  if (!grant || grant.id !== listingId || !repliesEnabled(grant)) return null;
  if (typeof policy !== 'function' && grant.limitedReplies !== policy.revision) return null;
  if (!await eligible(policy) || await offSwitch(api, switchesCovering(vivia, 'listingReadiness'))) return null;

  const { listing, medias, listingQuestions } = await api.gql<{ listingQuestions?: { edges: { node: QuestionRow }[] }; listing: Source | null; medias: { edges: { node: MediaRow }[] } }>(query, { id: listingId });
  const media = medias.edges.map(({ node }) => node);
  if (!listing || listing.id !== listingId || listing.limitedReplies !== grant.limitedReplies || !repliesEnabled(listing) ||
      listing.propertyId !== grant.propertyId || !listing.property || listing.property.id !== grant.propertyId ||
      listing.property.deletedAt !== null || listing.status !== 'AVAILABLE') return null;

  if (typeof policy === 'function') {
    if (!await eligible(policy)) return null;
    const [live] = await api.readAll<Permission & { status: string; lastConfirmedAt: string }>(
      'listings', 'id limitedReplies propertyId status lastConfirmedAt', filter,
    );
    if (live?.id !== listingId || live.limitedReplies !== grant.limitedReplies || live.propertyId !== grant.propertyId ||
        live.status !== 'AVAILABLE' || live.lastConfirmedAt !== listing.lastConfirmedAt) return null;
  }
  const now = clock();
  const context = buildViviaContext({ listing, property: listing.property, media, posts: [], questions: listingQuestions?.edges.map(({ node }) => node) ?? [] }, now);
  if (context.readiness.missing.includes('CONFIRMED') || new Date(listing.lastConfirmedAt) > now) return null;
  const property = context.property;
  const price = context.listing.askingPrice as { amountMicros: unknown; currencyCode: unknown } | null;
  const amount = Number(price?.amountMicros);
  const area = property?.area as { name?: string } | null;
  return {
    available: true,
    propertyType: listing.property.propertyType,
    questions: context.questions,
    askingPrice: Number.isSafeInteger(amount) && amount > 0 && price?.currencyCode === 'EGP' ? { amountMicros: amount, currencyCode: 'EGP' } : null,
    area: area?.name?.trim() || null,
    floor: validFact('floor', property?.floor) ? property.floor : null,
    rooms: validFact('rooms', property?.rooms) ? property.rooms : null,
    sizeM2: typeof property?.sizeM2 === 'number' && Number.isFinite(property.sizeM2) && property.sizeM2 > 0 ? property.sizeM2 : null,
    finishing: property?.finishing ?? null,
    licenceStatus: property?.licenceStatus ?? null,
    videoIds: context.media.filter((item) => typeof item.id === 'string' && item.kind === 'VIDEO' && (item.stage === 'EDITED' || item.stage === 'PUBLISHED')).map((item) => item.id),
  };
};

export const previewReply = async (api: Api, listingId: string, preview: Preview) => {
  const facts = await limitedReplyFacts(api, listingId, preview);
  if (!facts) return 'مفيش رد متاح دلوقتي. راجع الإذن وتأكيد العرض وربط العقار وتشغيل فيفيا.';
  const size = facts.sizeM2 === null ? 'المساحة لسه مش متأكد منها.' : `المساحة ${facts.sizeM2} متر مربع.`;
  if (!typeFacts(facts.propertyType).includes('floor')) return size;
  const floor = facts.floor === null ? 'الدور لسه مش متأكد عندي. تحب أتأكد لك، ولا نتكلم فيه وقت المعاينة؟'
    : facts.floor === 0 ? (facts.propertyType === 'SHOP' ? 'المحل أرضي.' : 'الشقة أرضي.') : `الدور ${facts.floor}.`;
  return `${size} ${floor}`;
};
