import { type Command, type Intent, cairoInstant, results, suitable } from 'src/decisions/call-session';
import { CALL, CALL_B6C, PERSON, uid, VIEWING } from 'src/ids';
import { type createApi, type Money } from 'src/jobs/api';
import { type BuyerContext } from 'src/logic-functions/buyer-context.logic-function';
import { STANDARD } from 'src/make-it-ours/state';
import { type ViewerAccess } from 'src/roles/viewer';

type Api = ReturnType<typeof createApi>;
type Agent = { id: string; name: { firstName: string; lastName: string } };
type Tour = {
  id: string; buyerId: string; listingId: string; propertyId: string; realtorId: string; partnerOperatorId: string;
  startsAt: string; name: string; status: string; notes: string; slotKey: string | null; viewingFee: Money;
};
const fields = 'id buyerId listingId propertyId realtorId partnerOperatorId startsAt name status notes slotKey viewingFee { amountMicros currencyCode }';
const v = VIEWING.field;
const tourFields = [v.name, v.status, v.buyer, v.property, v.listing, v.realtor, v.startsAt, v.notes, uid('viewing.partnerOperatorId'), uid('viewing.slotKey')];
export const canLog = (viewer: ViewerAccess) =>
  [CALL.field.person, CALL.field.name, CALL.field.channel, CALL.field.outcome, CALL.field.calledAt, CALL_B6C.objections]
    .every((field) => viewer.canUpdateField(CALL.object, field));
export const readTours = async (api: Api, viewer: ViewerAccess, id: string) => {
  if (!viewer.canRead(VIEWING.object) || !viewer.canReadField(STANDARD.person.object, PERSON.brokerStatus)
    || ![...tourFields, v.viewingFee].every((field) => viewer.canReadField(VIEWING.object, field))) return null;
  const [agents, tours] = await Promise.all([
    api.readAll<Agent>('people', 'id name { firstName lastName }', '{ brokerStatus: { eq: OUR_REALTOR } }'),
    api.readAll<Tour>('viewings', fields, '{ buyerId: { eq: "' + id + '" } partnerOperatorId: { is: NOT_NULL } }'),
  ]);
  return {
    agents: agents.filter((agent) => agent.id !== id && agent.name).map(({ id, name }) => ({ id, name: [name.firstName, name.lastName].filter(Boolean).join(' ') })),
    tours: tours.filter((tour) => tour.buyerId === id && tour.partnerOperatorId),
    editable: tourFields.every((field) => viewer.canUpdateField(VIEWING.object, field)),
  };
};

const stale = 'البيانات اتغيّرت. حدّث وراجع العميل والعرض والميعاد.';
const conflict = 'الميعاد مشغول. اختار وقت تاني.';
const validText = (value: unknown): value is string => typeof value === 'string' && value.length <= 3000;
const validId = (value: unknown): value is string => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const future = (time: string) => {
  const at = cairoInstant(time);
  return at && Date.parse(at) > Date.now() ? at : null;
};
const describe = (context: BuyerContext, intent: Intent) => {
  if (!validText(intent?.note) || !Array.isArray(intent.stops) || new Set(intent.stops).size !== intent.stops.length) return null;
  const wish = context.requests.find((w) => w.id === intent.wishId);
  if (!wish && (intent.wishId || intent.listingId || intent.stops.length)) return null;
  const selected = wish?.matches.find((m) => m.listingId === intent.listingId);
  if (intent.listingId && !selected) return null;
  const stops = intent.stops.map((id) => wish?.matches.find((m) => m.listingId === id && suitable(m)));
  if (stops.some((s) => !s) || new Set(stops.map((s) => s?.propertyId)).size !== stops.length) return null;
  const route = stops.map((s, i) => (i + 1) + '. ' + s?.name + ' (' + s?.listingId + ')').join(' ← ');
  return { first: stops[0], route, summary: [wish?.name, selected?.name, route, intent.note].filter(Boolean).join(' · ') };
};

export const applyCall = async (api: Api, buyerId: string, context: BuyerContext, cmd: Command): Promise<string | null> => {
  if (cmd?.action === 'log') {
    if (!context.canLog || !validId(cmd.token) || !Object.prototype.hasOwnProperty.call(results, cmd.outcome) || !Array.isArray(cmd.intents)
      || !validText(cmd.next) || !validText(cmd.objection) || !Number.isFinite(Date.parse(cmd.calledAt))) return stale;
    const lines = cmd.intents.map((intent) => describe(context, intent));
    if (lines.some((line) => !line)) return stale;
    const callback = cmd.outcome === 'CALL_BACK' ? cairoInstant(cmd.callback) : null;
    if (cmd.outcome === 'CALL_BACK' && !callback) return 'اختار ميعاد المكالمة بتوقيت القاهرة.';
    const name = [results[cmd.outcome], ...lines.map((line) => line?.summary), cmd.objection && 'الاعتراض: ' + cmd.objection,
      cmd.next && 'الجاي: ' + cmd.next, callback && 'اتصال بتوقيت القاهرة: ' + cmd.callback].filter(Boolean).join(' · ');
    const id = uid('manual-call.' + buyerId + '.' + cmd.token);
    const data = { id, name, personId: buyerId, calledAt: cmd.calledAt, channel: 'PHONE', outcome: cmd.outcome,
      objections: cmd.objection.trim() ? ['OTHER'] : [] };
    try {
      await api.createMany('Call', 'Calls', [data]);
    } catch (error) {
      const [saved] = await api.readWhereIn<typeof data>('calls', 'id name personId calledAt outcome', 'id', [id]);
      if (!saved) throw error;
      if (saved.personId !== buyerId || saved.name !== name || saved.outcome !== cmd.outcome || Date.parse(saved.calledAt) !== Date.parse(cmd.calledAt)) return stale;
    }
    return null;
  }
  const team = context.team;
  if (!team?.editable) return stale;
  const book = cmd.action === 'book' ? cmd : null;
  const previous = cmd.action !== 'book' && team.tours.find((tour) => tour.id === cmd.id);
  if (!book && (!previous || !validId(previous.id) || !validId(previous.slotKey) || !['BOOKED', 'CONFIRMED'].includes(previous.status)
    || previous.slotKey !== cmd.slotKey || !['move', 'cancel'].includes(cmd.action))) return stale;
  const startsAt = cmd.action === 'cancel' ? null : future(cmd.time);
  if (cmd.action !== 'cancel' && !startsAt) return 'اختار ميعاد جاي بتوقيت القاهرة من غير ساعة تغيير التوقيت.';
  const slotKey = startsAt && uid('joint-tour.' + startsAt);
  const realtorId = previous ? previous.realtorId : book?.realtorId;
  const partnerOperatorId = previous ? previous.partnerOperatorId : book?.partnerId;
  if (!validId(realtorId) || !validId(partnerOperatorId) || realtorId === partnerOperatorId) return stale;
  const agents = [realtorId, partnerOperatorId];
  const id = previous ? previous.id : uid('tour.' + buyerId + '.' + book?.token);
  if (startsAt) {
    const ids = JSON.stringify(agents);
    const busy = await api.readAll<Tour>('viewings', 'id startsAt',
      '{ status: { in: [BOOKED, CONFIRMED] } or: [{ realtorId: { in: ' + ids + ' } }, { partnerOperatorId: { in: ' + ids + ' } }] }');
    if (busy.some((tour) => tour.id !== id && Date.parse(tour.startsAt) === Date.parse(startsAt))) return conflict;
  }
  try {
    if (previous) {
      const patch = startsAt ? { startsAt, slotKey, status: 'BOOKED' } : { slotKey: null, status: 'CANCELLED' };
      const filter = { id: { eq: id }, buyerId: { eq: buyerId }, realtorId: { eq: realtorId }, partnerOperatorId: { eq: partnerOperatorId },
        or: [{ slotKey: { eq: previous.slotKey }, status: { eq: previous.status } },
          { slotKey: slotKey ? { eq: slotKey } : { is: 'NULL' }, status: { eq: patch.status } }] };
      const result = await api.gql<{ updateViewings: { id: string }[] }>(
        'mutation($filter: ViewingFilterInput!, $data: ViewingUpdateInput!) { updateViewings(filter: $filter, data: $data) { id } }',
        { filter, data: patch });
      return result.updateViewings.length === 1 ? null : stale;
    }
    if (!book || !validId(book.token) || ![book.agreement, book.scope, book.payer].every(validText)) return stale;
    const route = describe(context, book.intent);
    const names = agents.map((key) => team.agents.find((agent) => agent.id === key)?.name);
    if (!route?.first || names.some((name) => !name)) return stale;
    if (book.agreement && (!/^\d{1,8}(\.\d{1,2})?$/.test(book.agreement) || !book.scope.trim() || !book.payer.trim())) return 'راجع الرسوم والنطاق ومين هيدفع.';
    const fee = book.agreement ? 'رسوم متفق عليها: ' + book.agreement + ' جنيه · ' + book.scope + ' · على ' + book.payer : 'مفيش رسوم متفق عليها مسجلة';
    const notes = [route.route, book.intent.note, fee].filter(Boolean).join('\n');
    const name = [context.person.name.firstName, context.person.name.lastName, '·', route.first.name, '·', names.join(' + ')].join(' ');
    const data = { id, name, buyerId, listingId: route.first.listingId, propertyId: route.first.propertyId,
      startsAt, slotKey, realtorId, partnerOperatorId, notes, status: 'BOOKED', mode: 'IN_PERSON' };
    const replay = (saved: Tour) => saved.buyerId === buyerId && saved.listingId === data.listingId && saved.propertyId === data.propertyId
      && saved.slotKey === slotKey && saved.realtorId === realtorId && saved.partnerOperatorId === partnerOperatorId && saved.notes === notes;
    const existing = team.tours.find((t) => t.id === id);
    if (existing) return replay(existing) ? null : stale;
    try {
      await api.createMany('Viewing', 'Viewings', [data]);
    } catch (error) {
      const [saved] = await api.readWhereIn<Tour>('viewings', fields, 'id', [id]);
      if (saved) return replay(saved) ? null : stale;
      throw error;
    }
    return null;
  } catch (error) {
    if (/duplicate|unique constraint/i.test(String(error))) return conflict;
    throw error;
  }
};
