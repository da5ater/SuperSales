import { useState } from 'react';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type InventoryGap } from 'src/jobs/inventory-gap';

const row = { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' } as const;
const line = { borderTop: '1px solid #94a3b866', paddingBlock: 8 } as const;
const control = { minHeight: 40, maxWidth: '100%', font: 'inherit', borderRadius: 6, padding: '4px 8px' } as const;
const link = { target: '_blank', rel: 'noopener noreferrer' };

const useDisplay = (gap: InventoryGap) => {
  const { t, en, locale } = useOfficeLanguage();
  const names = new Map(gap.areas.map((a) => [a.id, a.name]));
  const area = (id: string) => names.get(id) || t('منطقة من غير اسم', 'Unnamed area');
  const kind = (key: string | null) => key
    ? widgetLabel(PROPERTY_TYPES.find(([value]) => value === key)?.[1] ?? key, en)
    : t('أي نوع', 'Any type');
  const deal = (type: string) => type === 'SALE' ? t('شراء', 'Buy') : t('إيجار شهري', 'Monthly rent');
  const money = (price: number | null) => price === null
    ? t('السعر مش معروف', 'Price unknown')
    : price.toLocaleString('en-US', { maximumFractionDigits: 6 }) + t(' ج', ' EGP');
  const range = (min: number | null, max: number) => [
    min ? t('من ', 'From ') + money(min) : '',
    t('لحد ', 'Up to ') + money(max),
  ].filter(Boolean).join(' ');
  const date = (at: string | null) => at && Number.isFinite(Date.parse(at))
    ? new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })
    : t('التاريخ مش مسجل', 'Date unknown');
  return { t, area, kind, deal, money, range, date };
};

export const SourcingAction = ({ gap, today = false }: { gap: InventoryGap; today?: boolean }) => {
  const { t, area, deal, kind, range } = useDisplay(gap);
  const action = gap.recommendation;
  if (!action) return null;
  return (
    <div data-testid={today ? 'today-inventory-action' : 'inventory-gap-action'}>
      <strong>{t('دوّر على', 'Source')} · {kind(action.propertyType)} · {deal(action.dealType)}</strong>
      {' · '}<a {...link} href={`/object/area/${action.areaId}`}><bdi>{area(action.areaId)}</bdi></a>
      {action.dealType === 'SALE' && <> · {action.paymentMode === 'CASH' ? t('كاش', 'Cash') : t('تقسيط', 'Installments')}</>}
      {' · '}<bdi>{range(action.min, action.budget)}</bdi>
      {' · '}{t('مشترين من غير عقار مناسب', 'Unmatched buyers')} · {action.buyerIds.length}
    </div>
  );
};

export const InventoryPanel = ({ gap, held }: { gap: InventoryGap; held: number | null }) => {
  const { t, area, kind, deal, money, range, date } = useDisplay(gap);
  const [areaId, setAreaId] = useState('');
  const [dealType, setDealType] = useState('');
  const [stockFirst, setStockFirst] = useState(false);
  const inScope = (item: { areaId: string; dealType: string }) =>
    (!areaId || item.areaId === areaId) && (!dealType || item.dealType === dealType);
  const buyers = gap.buyers.map((buyer) => ({
    ...buyer,
    example: buyer.rejections.find(inScope),
    wishes: buyer.wishes.filter((wish) =>
      (!areaId || wish.areaIds.includes(areaId)) && (!dealType || wish.dealType === dealType)),
  })).filter((buyer) => buyer.wishes.length);
  const homes = gap.homes.filter(inScope);
  const listingNames = new Map(gap.homes.map((home) => [home.listingId, home.name]));
  const buyerNames = new Map(buyers.map((buyer) => [buyer.id, buyer.name]));
  const sales = gap.sales.filter(inScope);
  const available = new Set(homes.filter((home) => !home.stale).map((home) => home.id));
  const stale = new Set(homes.filter((home) => home.stale && !available.has(home.id)).map((home) => home.id));
  const unmatched = buyers.filter((buyer) => buyer.reason !== 'matched');
  const action = gap.recommendation;
  const reasons = {
    matched: t('فيه عقار مناسب', 'Matched'),
    budget: t('فوق الميزانية', 'Over budget'),
    below: t('أقل من الحد الأدنى', 'Below minimum budget'),
    terms: t('شروط الدفع أو الملكية مش مناسبة', 'Payment terms or ownership rule out a match'),
    missing: t('بيانات ناقصة، راجع العرض', 'Missing details, check the listing'),
    stale: t('محتاجين نأكد التوفر', 'Availability needs confirmation'),
    none: t('مفيش عقار متاح بالمواصفات دي', 'No available home fits this request'),
  };

  const demand = (
    <div data-testid="inventory-gap-buyers">
      <strong>{t('الطلبات الشغالة', 'Active requests')} · {buyers.reduce((count, buyer) => count + buyer.wishes.length, 0)}</strong>
      {buyers.map((buyer) => (
        <div style={line} key={buyer.id} data-testid={`inventory-gap-buyer-${buyer.id}`}>
          <a {...link} href={`/object/person/${buyer.id}`}><bdi>{buyer.name || t('المشتري', 'Buyer')}</bdi></a>
          {' · '}<strong>{reasons[buyer.matchIds.length ? 'matched' : buyer.example?.reason ?? 'none']}</strong>
          {buyer.example && <a {...link} href={`/object/listing/${buyer.example.listingId}`}>
            {' · '}{t('مثال', 'Example')} · <bdi>{area(buyer.example.areaId)}</bdi> · {deal(buyer.example.dealType)}
            {' · '}<bdi>{listingNames.get(buyer.example.listingId)}</bdi>
          </a>}
          {buyer.wishes.map((wish) => (
            <div key={wish.id}>
              <a {...link} href={`/object/wish/${wish.id}`}>{deal(wish.dealType)} · {wish.propertyTypes.map(kind).join(' / ') || kind(null)}</a>
              {' · '}<bdi>{wish.areaIds.map(area).join(' / ')}</bdi> · <bdi>{range(wish.min, wish.budget)}</bdi>
              {wish.moveInBy && <> · {t('السكن قبل', 'Move in by')} <bdi>{wish.moveInBy.slice(0, 10)}</bdi></>}
            </div>
          ))}
          {buyer.matchIds.map((id) => (
            <div key={id}><a {...link} href={`/object/listing/${id}`}>{t('عرض مناسب', 'Matching listing')} · <bdi>{listingNames.get(id)}</bdi></a></div>
          ))}
        </div>
      ))}
    </div>
  );
  const stock = (
    <div data-testid="inventory-gap-homes">
      <strong>{t('العقارات', 'Homes')} · {available.size + stale.size}</strong>
      {homes.map((home) => (
        <div style={line} key={home.listingId} data-testid={`inventory-gap-home-${home.id}`}>
          <a {...link} href={`/object/property/${home.id}`}><bdi>{home.name || kind(home.propertyType)}</bdi></a>
          {' · '}{kind(home.propertyType)} · {deal(home.dealType)} · <bdi>{area(home.areaId)}</bdi>
          <div>
            <a {...link} href={`/object/listing/${home.listingId}`}>{t('السعر المطلوب', 'Asking price')} · <bdi>{money(home.asking)}</bdi></a>
            {' · '}{t('إعادة نشر', 'Reposts')} · {home.reposts}
          </div>
          <strong>{home.stale ? t('قديم', 'Stale') : t('متاح', 'Available')}</strong>
          {' · '}{t('آخر تأكيد', 'Last confirmed')} · <bdi>{date(home.confirmedAt)}</bdi>
        </div>
      ))}
      <strong>{t('صفقات خلصت بتاريخ اتفاق الشهر ده', 'Closed deals agreed this month')} · {sales.length}</strong>
      {sales.filter((sale) => sale.price !== null).length < 3 && <div>{t('العينة صغيرة، ما تعتمدش عليها في التسعير.', 'Small sample. Avoid using it to set a price.')}</div>}
      {sales.map((sale) => (
        <div style={line} key={sale.id}>
          <a {...link} href={`/object/deal/${sale.id}`}>{t('سعر الإقفال المسجل', 'Recorded closing price')} · <bdi>{money(sale.price)}</bdi></a>
          {' · '}<a {...link} href={`/object/property/${sale.propertyId}`}>{kind(sale.propertyType)} · {deal(sale.dealType)}</a>
          {' · '}<bdi>{area(sale.areaId)}</bdi> · <bdi>{date(sale.agreedAt)}</bdi>
        </div>
      ))}
    </div>
  );

  return (
    <div data-testid="inventory-gap" style={{ ...line, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong>{t('الطلب والعقارات المتاحة', 'Demand and available inventory')}</strong>
      <div>{t('بتوقيت القاهرة', 'Cairo time')} · <bdi>{date(gap.asOf)}</bdi>
        {' · '}{t('مدة صلاحية تأكيد التوفر بالأيام', 'Availability confirmation window in days')} · {gap.freshnessDays}
      </div>
      <div style={row}>
        <select style={control} aria-label={t('المنطقة', 'Area')} data-testid="inventory-gap-area" value={areaId} onChange={(e) => setAreaId(readSerializedValue(e) ?? '')}>
          <option value="">{t('كل المناطق', 'All areas')}</option>
          {gap.areas.map((a) => <option key={a.id} value={a.id}>{area(a.id)}</option>)}
        </select>
        <select style={control} aria-label={t('نوع الصفقة', 'Deal type')} data-testid="inventory-gap-deal" value={dealType} onChange={(e) => setDealType(readSerializedValue(e) ?? '')}>
          <option value="">{t('شراء وإيجار', 'Buy and rent')}</option>
          <option value="SALE">{deal('SALE')}</option>
          <option value="RENT">{deal('RENT')}</option>
        </select>
        {[false, true].map((first) => (
          <button key={String(first)} type="button" aria-pressed={first === stockFirst} data-testid={first ? 'inventory-gap-stock' : 'inventory-gap-demand'}
            style={{ ...control, cursor: 'pointer', border: '1px solid #94a3b888', color: 'inherit', fontWeight: first === stockFirst ? 600 : 400, background: first === stockFirst ? '#94a3b833' : 'transparent' }}
            onClick={() => setStockFirst(first)}>
            {first ? t('العقارات الأول', 'Inventory first') : t('الطلب الأول', 'Demand first')}
          </button>
        ))}
      </div>
      <div style={row} aria-live="polite" data-testid="inventory-gap-summary">
        <span>{t('مشترين مؤهلين', 'Qualified buyers')} · {buyers.length}</span>
        <span>{t('مشترين من غير عقار مناسب', 'Unmatched buyers')} · {unmatched.length}</span>
        <span>{t('عقارات متاحة', 'Available homes')} · {available.size}</span>
        <span>{t('عقارات قديمة', 'Stale homes')} · {stale.size}</span>
      </div>
      <div>{t('كل مشتري وكل عقار بيتحسب مرة. لو فيه عرض مناسب لأي طلب للمشتري حتى برّه الفلتر، مش هنطلب عقار تاني.', 'Each buyer and property counts once. A match for any request, even outside these filters, covers that buyer.')}</div>
      <div>{t('في المكتب كله · طلبات انتهت', 'Office total · Expired requests')} · {gap.expired} · {t('سجلات ناقصة', 'Incomplete records')} · {gap.missing}</div>
      {held !== null && held > 0 && <div>{t('المطلوب من المعاينات بحضور المشتري', 'Attended viewings needed')} · {held}
        {' · '}{t('العقار المناسب بيفتح فرصة لمعاينة، والحضور بيتحسب بعد تسجيله بس.', 'A suitable home makes a viewing possible. Only recorded attendance counts.')}</div>}
      {action && inScope(action) ? (
        <div>
          <SourcingAction gap={gap} />
          <div style={row}>
            {t('أكبر مجموعة طلبات بميزانية مشتركة', 'Largest group with a shared budget range')}
            {action.buyerIds.map((id) => (
              <a key={id} {...link} href={`/object/person/${id}`}><bdi>{buyerNames.get(id) || t('المشتري', 'Buyer')}</bdi></a>
            ))}
          </div>
          {action.paymentMode === 'INSTALLMENTS' && <div>{t('راجع المقدّم وعدد السنين لكل طلب.', 'Check the deposit and term for each request.')}</div>}
        </div>
      ) : action ? (
        <div>{t('اقتراح البحث للمكتب برّه الفلاتر دي. اعرض كل المناطق وأنواع الصفقات.', 'The office sourcing action is outside these filters. Show all areas and deal types.')}
          {' · '}<bdi>{area(action.areaId)}</bdi> · {deal(action.dealType)}
        </div>
      ) : <div>{t('مفيش اقتراح بحث للهدف هنا', 'No sourcing recommendation for the target here')}</div>}
      {stockFirst ? stock : demand}
      {stockFirst ? demand : stock}
    </div>
  );
};
