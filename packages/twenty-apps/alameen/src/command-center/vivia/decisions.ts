// Vivia's decisions (#85 slice 2): a live listing she cannot answer from yet. The queue reads the listing's
// stored checklist (viviaReady, viviaMissing, kept current by the readiness triggers), never Vivia's events.
import { type DecisionItem, type DecisionSpec } from 'src/command-center/contract';
import { about, toPrice } from 'src/command-center/crm/labels';
import { LISTING } from 'src/ids';
import { type Money } from 'src/jobs/api';
import { progressText } from 'src/vivia/checklist';
import { READINESS_ITEMS } from 'src/vivia/readiness';

const LABEL: Record<string, string> = Object.fromEntries(READINESS_ITEMS);

type NotReadyListing = { id: string; name: string | null; askingPrice: Money; listedAt: string | null; viviaProgress: number | null; viviaMissing: string[] | null; viviaCheckedAt: string | null };

export const VIVIA_DECISIONS: Record<'listing.notReady', DecisionSpec> = {
  'listing.notReady': {
    label: 'عرض مش جاهز لفيفيا',
    urgency: 1,
    access: { objects: [LISTING.object], fields: [], money: [{ object: LISTING.object, field: LISTING.field.askingPrice }] },
    // There is nothing to approve: the checklist closes when the missing items are filled in (Edit opens the
    // listing), and the readiness triggers then flip viviaReady. A button that only said "done" would hide
    // a listing that is still not ready, so this type has no approve.
    approve: null,
    read: async (api) => {
      const listings = await api.readAll<NotReadyListing>(
        'listings',
        'id name listedAt viviaMissing viviaProgress viviaCheckedAt askingPrice { amountMicros currencyCode }',
        '{ status: { in: [AVAILABLE, UNCONFIRMED] }, viviaReady: { eq: false } }',
      );
      return listings.map((listing): DecisionItem => {
        const missing = listing.viviaMissing ?? [];
        return {
          recordId: listing.id,
          // The checklist is the item: a skip holds until what is missing changes. An unchecked listing needs a
          // version that is not empty: Twenty stores '' as null, and a skip would never match it.
          version: [...missing].sort().join(',') || 'unchecked',
          line: about('عرض مش جاهز لفيفيا', listing.name ?? ''),
          detail: [progressText(listing.viviaProgress, missing, false), ...missing.map((item) => LABEL[item] ?? item), ...(listing.viviaCheckedAt ? [new Date(listing.viviaCheckedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })] : [])].join(' · '),
          money: toPrice(listing.askingPrice),
          dueAt: null,
          open: { subject: 'listing', id: listing.id },
        };
      });
    },
  },
};
