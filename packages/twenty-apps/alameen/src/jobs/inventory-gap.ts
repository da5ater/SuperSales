import { egpAmount, type Money } from 'src/jobs/api';
import { staleBefore, UNCONFIRM_DAYS } from 'src/jobs/freshness';
import { type DealType } from 'src/jobs/market';
import { compareOffer, FOREIGN, type WishRow } from 'src/jobs/match';
import { listingRow, type Listing, wishRow, type Wish } from 'src/jobs/match-run';
import { cairoMonth } from 'src/jobs/monthly-target';

export type RequestRow = Wish & { moveInBy: string | null };
export type StockRow = Listing & { propertyId: string | null; lastConfirmedAt: string | null };
export type SaleRow = {
  id: string; stage: string; dealType: DealType; agreedAt: string | null; soldPrice: Money;
  propertyId: string | null; property: { areaId: string | null; propertyType: string | null } | null;
};
type Sources = {
  areas: { id: string; name: string }[];
  wishes: RequestRow[];
  listings: StockRow[];
  sales: SaleRow[];
};
type Need = {
  id: string; areaIds: string[]; propertyTypes: string[]; dealType: DealType;
  budget: number; min: number | null; moveInBy: string | null;
};
const priority = ['budget', 'below', 'terms', 'missing', 'stale'] as const;
type Rejection = { areaId: string; dealType: DealType; listingId: string; reason: typeof priority[number] };
type Buyer = {
  id: string; name: string; wishes: Need[]; matchIds: string[];
  reason: 'matched' | Rejection['reason'] | 'none';
  rejections: Rejection[];
};
type Recommendation = {
  areaId: string; propertyType: string | null; dealType: DealType;
  paymentMode: 'CASH' | 'INSTALLMENTS'; min: number; budget: number; buyerIds: string[];
};
type Demand = { buyerId: string; need: Need; wish: WishRow };

const recommend = (unmet: Demand[]): Recommendation | null => {
  const groups = new Map<string, { areaId: string; rows: Demand[] }>();
  for (const row of unmet) {
    for (const area of row.need.areaIds) {
      const key = row.need.dealType + area;
      const group = groups.get(key) ?? { areaId: area, rows: [] };
      group.rows.push(row);
      groups.set(key, group);
    }
  }
  let best: Recommendation | null = null;
  for (const { areaId, rows } of groups.values()) {
    const { dealType } = rows[0].need;
    const types = new Set<string | null>(rows.flatMap(({ need }) => need.propertyTypes));
    if (!types.size) types.add(null);
    for (const propertyType of types) {
      for (const paymentMode of ['CASH', 'INSTALLMENTS'] as const) {
        if (dealType === 'RENT' && paymentMode !== 'CASH') continue;
        const compatible = rows.filter(({ need, wish }) =>
          (!need.propertyTypes.length || (propertyType && need.propertyTypes.includes(propertyType)))
          && (dealType === 'RENT' || wish.paymentMode === 'EITHER' || wish.paymentMode === paymentMode));
        for (const budget of new Set(compatible.map(({ need }) => need.budget))) {
          const buyers = new Map<string, number>();
          for (const { buyerId, need } of compatible) {
            if ((need.min ?? 0) <= budget && budget <= need.budget) {
              buyers.set(buyerId, Math.min(buyers.get(buyerId) ?? Infinity, need.min ?? 0));
            }
          }
          if (!best || buyers.size > best.buyerIds.length) {
            best = { areaId, propertyType, dealType, paymentMode, min: Math.max(...buyers.values()), budget, buyerIds: [...buyers.keys()] };
          }
        }
      }
    }
  }
  return best;
};

const positive = (money: Money) => {
  const value = egpAmount(money);
  return value && Number.isFinite(value) && value > 0 ? value : null;
};

const qualified = new Set(['QUALIFIED', 'CALL_BOOKED', 'CALL', 'FEE_AGREED', 'VIEWING']);

export const inventoryGap = ({ wishes, listings, sales, areas }: Sources, now: Date, planGap: number | null) => {
  const month = cairoMonth(now);
  const today = month.key + '-' + String(month.day).padStart(2, '0');
  const cutoff = staleBefore(now).getTime();
  const areaIds = new Set(areas.map(({ id }) => id));
  let missing = 0;
  let expired = 0;
  const stock = new Map<string, { listing: StockRow; stale: boolean; time: number; reposts: number }>();
  for (const listing of listings) {
    if (listing.status !== 'AVAILABLE' && listing.status !== 'UNCONFIRMED') continue;
    if (!listing.propertyId || !listing.property?.propertyType || !listing.property.areaId || !areaIds.has(listing.property.areaId)) {
      missing++;
      continue;
    }
    const key = listing.dealType + listing.propertyId;
    const time = Date.parse(listing.lastConfirmedAt ?? '');
    const valid = Number.isFinite(time) && time <= now.getTime();
    const stale = listing.status !== 'AVAILABLE' || !valid || time <= cutoff;
    const prior = stock.get(key);
    const rank = valid ? time : -Infinity;
    if (!prior || (prior.stale && !stale) || (prior.stale === stale && (rank > prior.time || (rank === prior.time && listing.id < prior.listing.id)))) {
      stock.set(key, { listing, stale, time: rank, reposts: prior ? prior.reposts + 1 : 0 });
    } else prior.reposts++;
  }
  const homes = [...stock.values()].map(({ listing, stale, reposts }) => ({
    id: listing.propertyId!, name: listing.name ?? '', listingId: listing.id,
    areaId: listing.property!.areaId!, propertyType: listing.property!.propertyType,
    dealType: listing.dealType, asking: positive(listing.askingPrice), confirmedAt: listing.lastConfirmedAt, stale, reposts,
  }));
  const offers = [...stock.values()].map(({ listing, stale }) => ({ offer: listingRow(listing), stale }));
  const requests = new Map<string, Map<string, Demand>>();
  for (const source of [...wishes].sort((a, b) => a.id.localeCompare(b.id))) {
    if (source.status !== 'ACTIVE' || !qualified.has(source.buyer?.buyerStage ?? '')) continue;
    if (source.moveInBy && source.moveInBy.slice(0, 10) < today) {
      expired++;
      continue;
    }
    const wish = wishRow(source);
    const { buyerId, budgetMin, budgetMax, paymentMode, downPaymentMax, installmentYearsMin } = wish;
    const locations = [...new Set(wish.areaIds.filter((id) => areaIds.has(id)))].sort();
    if (!buyerId || !locations.length || typeof budgetMax !== 'number' || !Number.isFinite(budgetMax) || budgetMax <= 0
      || budgetMin === FOREIGN || (budgetMin !== null && !(budgetMin >= 0 && budgetMin <= budgetMax))
      || (paymentMode === 'INSTALLMENTS' && downPaymentMax === FOREIGN)) {
      missing++;
      continue;
    }
    const need = {
      areaIds: locations, propertyTypes: [...new Set(wish.propertyTypes)].sort(), dealType: wish.dealType,
      budget: budgetMax, min: budgetMin, moveInBy: source.moveInBy,
    };
    const key = JSON.stringify([need, paymentMode, downPaymentMax, installmentYearsMin]);
    const own = requests.get(buyerId) ?? new Map<string, Demand>();
    if (!own.has(key)) own.set(key, { buyerId, need: { id: wish.id, ...need }, wish });
    requests.set(buyerId, own);
  }
  const unmet: Demand[] = [];
  const buyers: Buyer[] = [];
  for (const [id, own] of requests) {
    const rows = [...own.values()];
    const matches = new Set<string>();
    const examples = new Map<string, Rejection>();
    for (const { wish, need } of rows) {
      for (const { offer, stale } of offers) {
        if (offer.dealType !== wish.dealType || !wish.areaIds.includes(offer.areaId!)
          || (wish.propertyTypes.length && !wish.propertyTypes.includes(offer.propertyType!))) continue;
        let reason: Rejection['reason'];
        if (stale) reason = 'stale';
        else if (typeof offer.total !== 'number' || !Number.isFinite(offer.total)) reason = 'missing';
        else if (compareOffer(wish, offer).fit === 'EXACT') {
          matches.add(offer.id);
          continue;
        } else if (offer.total > need.budget) reason = 'budget';
        else if (offer.total < (need.min ?? 0)) reason = 'below';
        else reason = 'terms';
        const key = offer.dealType + offer.areaId;
        const prior = examples.get(key);
        if (!prior || priority.indexOf(reason) < priority.indexOf(prior.reason)) {
          examples.set(key, { areaId: offer.areaId!, dealType: offer.dealType, listingId: offer.id, reason });
        }
      }
    }
    if (!matches.size) unmet.push(...rows);
    const rejections = matches.size ? [] : [...examples.values()].sort((a, b) => priority.indexOf(a.reason) - priority.indexOf(b.reason));
    buyers.push({
      id, name: rows[0].wish.buyerName, wishes: rows.map(({ need }) => need), matchIds: [...matches],
      rejections, reason: matches.size ? 'matched' : rejections[0]?.reason ?? 'none',
    });
  }
  const contracts = new Map<string, SaleRow>();
  for (const sale of sales) {
    if (sale.stage !== 'CLOSED') continue;
    const date = Date.parse(sale.agreedAt ?? '');
    if (date < Date.parse(month.start) || date > now.getTime()) continue;
    if (!Number.isFinite(date) || !sale.propertyId || !sale.property?.areaId || !sale.property.propertyType || !areaIds.has(sale.property.areaId)) {
      missing++;
      continue;
    }
    const key = sale.dealType + sale.propertyId;
    const prior = contracts.get(key);
    if (!prior || date > Date.parse(prior.agreedAt!) || (date === Date.parse(prior.agreedAt!) && sale.id < prior.id)) contracts.set(key, sale);
  }
  return {
    asOf: now.toISOString(), freshnessDays: UNCONFIRM_DAYS, areas, buyers, homes, missing, expired,
    sales: [...contracts.values()].map((sale) => ({
      id: sale.id, propertyId: sale.propertyId!, areaId: sale.property!.areaId!, propertyType: sale.property!.propertyType!,
      dealType: sale.dealType, price: positive(sale.soldPrice), agreedAt: sale.agreedAt,
    })),
    recommendation: planGap && planGap > 0 ? recommend(unmet) : null,
  };
};

export type InventoryGap = ReturnType<typeof inventoryGap>;
