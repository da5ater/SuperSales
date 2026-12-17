// Viewings still to book (#74): a buyer who agreed the fee is shown flats next, and one whose viewing was
// cancelled or missed needs another. Read from the people and their viewings, so booking a viewing (or moving the
// buyer on, or losing them) clears the item by itself; there is nothing to approve.
import { type Api, type DecisionItem } from 'src/command-center/contract';
import { about, stage } from 'src/command-center/crm/labels';
import { isolate } from 'src/command-center/emit';

type FullName = { firstName: string | null; lastName: string | null } | null;
type Phones = { primaryPhoneNumber: string | null; primaryPhoneCallingCode: string | null } | null;

export type ToBookBuyerRow = { id: string; name: FullName; phones: Phones; buyerStage: string; lostReason: string | null };
export type ToBookViewingRow = { id: string; status: string; startsAt: string | null; createdAt: string; buyerId: string | null };

export const TO_BOOK_STAGES = ['FEE_AGREED', 'VIEWING'] as const;
// Booked or confirmed: a viewing is on the calendar, whether or not its time has passed (a past one nobody closed
// is a different miss, not a viewing to book).
const OPEN = new Set(['BOOKED', 'CONFIRMED']);
const MISSED_LINE: Record<string, string> = { CANCELLED: 'المعاينة اتلغت، احجزله تاني', NO_SHOW: 'ماجاش المعاينة، احجزله تاني' };
export const TO_BOOK_LINE = 'محتاج معاينة تتحجز';

const fullName = (name: FullName) => `${name?.firstName ?? ''} ${name?.lastName ?? ''}`.trim();
const phoneOf = (phones: Phones) => (phones?.primaryPhoneNumber ? `${phones.primaryPhoneCallingCode ?? ''}${phones.primaryPhoneNumber}` : null);
const when = (viewing: ToBookViewingRow) => Date.parse(viewing.startsAt ?? viewing.createdAt);

// The item for one buyer, or null when a viewing is on the calendar or the last one went ahead. A buyer at
// FEE_AGREED needs one unless one is open; at VIEWING only when there is none yet or the last was cancelled or
// missed (a done viewing leaves the next step to the buyer's answer, not to a new booking).
export const toBookItem = (buyer: ToBookBuyerRow, viewings: readonly ToBookViewingRow[]): DecisionItem | null => {
  if (viewings.some((viewing) => OPEN.has(viewing.status))) return null;
  const last = [...viewings].sort((a, b) => when(b) - when(a))[0];
  if (buyer.buyerStage === 'VIEWING' && last && !MISSED_LINE[last.status]) return null;
  const phone = phoneOf(buyer.phones);
  return {
    recordId: buyer.id,
    // A skip holds until the stage or the last viewing changes: a new cancellation asks again.
    version: `${buyer.buyerStage}|${last ? `${last.id}:${last.status}` : 'none'}`,
    line: about((last && MISSED_LINE[last.status]) || TO_BOOK_LINE, fullName(buyer.name)),
    detail: [`مشتري: ${stage('buyer', buyer.buyerStage)}`, phone ? isolate(phone) : null].filter(Boolean).join(' · '),
    money: { amount: null, currency: null },
    dueAt: null,
    open: { subject: 'person', id: buyer.id },
  };
};

export const readViewingsToBook = async (api: Api): Promise<DecisionItem[]> => {
  const buyers = (
    await api.readAll<ToBookBuyerRow>(
      'people',
      'id name { firstName lastName } phones { primaryPhoneNumber primaryPhoneCallingCode } buyerStage lostReason',
      `{ buyerStage: { in: [${TO_BOOK_STAGES.join(', ')}] } }`,
    )
  ).filter((buyer) => buyer.lostReason !== 'SPAM');
  if (buyers.length === 0) return [];
  const viewings = await api.readWhereIn<ToBookViewingRow>(
    'viewings',
    'id status startsAt createdAt buyerId',
    'buyerId',
    buyers.map((buyer) => buyer.id),
  );
  const byBuyer = new Map<string, ToBookViewingRow[]>();
  for (const viewing of viewings) if (viewing.buyerId) byBuyer.set(viewing.buyerId, [...(byBuyer.get(viewing.buyerId) ?? []), viewing]);
  return buyers.map((buyer) => toBookItem(buyer, byBuyer.get(buyer.id) ?? [])).filter((item): item is DecisionItem => item !== null);
};
