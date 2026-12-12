// Booked viewings with no fee agreed (#69, Funnel v2 step 6): the fee % is agreed on a call before the buyer is
// shown anything. Saving a viewing without it is allowed; this decision is the flag. It clears itself when
// someone fills the fee % or the viewing is done, cancelled or missed, so there is nothing to approve.
import { type Api, type DecisionItem } from 'src/command-center/contract';
import { about, toPrice } from 'src/command-center/crm/labels';
import { isolate } from 'src/command-center/emit';
import { type Money } from 'src/jobs/api';

type FullName = { firstName: string | null; lastName: string | null } | null;
type ViewingRow = {
  id: string;
  name: string | null;
  startsAt: string | null;
  buyer: { name: FullName } | null;
  listing: { name: string | null; askingPrice: Money } | null;
};

const fullName = (name: FullName) => `${name?.firstName ?? ''} ${name?.lastName ?? ''}`.trim();

export const FEE_MISSING_LINE = 'معاينة محجوزة من غير عمولة متفق عليها';

export const readViewingsWithoutFee = async (api: Api): Promise<DecisionItem[]> => {
  const viewings = await api.readAll<ViewingRow>(
    'viewings',
    'id name startsAt buyer { name { firstName lastName } } listing { name askingPrice { amountMicros currencyCode } }',
    '{ status: { in: [BOOKED, CONFIRMED] }, feePercent: { is: NULL } }',
  );
  return viewings.map((viewing): DecisionItem => {
    const buyer = fullName(viewing.buyer?.name ?? null);
    const listing = viewing.listing?.name?.trim() ?? '';
    return {
      recordId: viewing.id,
      // A rescheduled viewing asks again after a skip.
      version: viewing.startsAt ?? viewing.id,
      line: about(FEE_MISSING_LINE, viewing.name ?? ''),
      detail: [buyer ? isolate(buyer) : null, listing ? isolate(listing) : null].filter(Boolean).join(' · ') || null,
      money: viewing.listing ? toPrice(viewing.listing.askingPrice) : { amount: null, currency: null },
      dueAt: viewing.startsAt,
      open: { subject: 'viewing', id: viewing.id },
    };
  });
};
