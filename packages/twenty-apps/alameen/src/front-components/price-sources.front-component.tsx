import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { Difference, PriceHelp, SavedType, SourceSwitch, SpokenAnswer, Terms } from 'src/front-components/buyer-brief';
import { FINISHINGS } from 'src/fields/finishings';
import { callRoute } from 'src/front-components/app-route';
import { AreaReference, OwnerAnswer } from 'src/front-components/price-explanation';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { PRICE_SOURCES_FRONT_COMPONENT } from 'src/ids';
import { amount, type Amount } from 'src/jobs/api';
import { callBrief } from 'src/pricing/brief';
import { type Comparisons, type Group } from 'src/pricing/comparisons';
import { calculation, exact as exactPrice, mapTarget, safeUrl, unitLabel } from 'src/pricing/display';
import { type Contact, type Original, type Sources } from 'src/pricing/read';
import { type Reference } from 'src/pricing/reference';

const exact = (price: Parameters<typeof exactPrice>[0], en: boolean) => {
  const value = exactPrice(price);
  if (!en) return value;
  if (value === 'مش مسجّل') return 'Not recorded';
  return value.replace(/ جنيه$/, ' EGP').replace(/ \(العملة مش مسجّلة\)$/, ' (currency unknown)');
};

const finishes: Record<string, string> = Object.fromEntries(FINISHINGS.map(([key, label]) => [key, label]));
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const button = { cursor: 'pointer', border: '1px solid #99c2bd', background: '#edf8f7', color: '#124942', borderRadius: 6, padding: '6px 10px', fontSize: 14 };
const amountStyle = { display: 'block', fontSize: 'clamp(16px, 1.1em, 20px)', marginBlock: 4 };
const section = { borderTop: '1px solid #94a3b866', paddingBlock: 8 };

const usePriceLabels = () => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const date = (value: string | null) => value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleDateString(locale, { timeZone: 'Africa/Cairo' })
    : t('التاريخ مش مسجّل', 'Date not recorded');
  const source: Record<string, string> = {
    OWNER: t('المالك', 'Owner'), OTHER_OFFICE: t('مكتب تاني', 'Another office'), FACEBOOK_GROUP: t('جروب فيسبوك', 'Facebook group'),
    SIGN: t('يافطة', 'Sign'), OUR_DEAL: t('صفقة لينا', 'Our deal'), REFERRAL: t('حد رشّح لنا العقار', 'Property referral'),
  };
  const stage: Record<string, string> = {
    AGREED: t('اتفقنا', 'Agreed'), CONTRACT_SIGNED: t('اتكتب العقد', 'Contract signed'), CLOSED: t('خلصت', 'Closed'), FELL_THROUGH: t('اتفركشت', 'Fell through'),
  };
  const restricted = t('مش متاح بصلاحياتك', 'unavailable with your permissions');
  const unknown = t('مش معروف', 'Unknown');
  const recorder = (actor: Sources['listing']['createdBy']) =>
    actor === undefined ? restricted
      : actor?.source === 'IMPORT' ? t('استيراد · اسم الشخص مش معروف', 'Imported · person unknown')
      : actor?.source && actor.source !== 'MANUAL' ? t('تسجيل آلي · اسم الشخص مش معروف', 'Recorded automatically · person unknown')
      : actor?.name?.trim() || unknown;
  return { en, t, dir, date, source, stage, restricted, unknown, recorder };
};

const RecordLink = ({ kind, id, name }: { kind: string; id: string; name: string | null }) => {
  const { t } = useOfficeLanguage();
  return (
    <a href={`/object/${kind}/${id}`} target="_blank" rel="noopener noreferrer">
      <bdi>{name || t('افتح السجل', 'Open record')}</bdi>
    </a>
  );
};
const External = ({ link }: { link: string | null | undefined }) => {
  const { t } = useOfficeLanguage();
  const url = safeUrl(link);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{t('افتح البوست ↗', 'Open post ↗')}</a> : <span>{t('مفيش رابط متاح', 'No link available')}</span>;
};

const PersonLink = ({ person }: { person?: Contact | null }) => {
  const { restricted, unknown } = usePriceLabels();
  if (person === undefined) return <>{restricted}</>;
  if (!person) return <>{unknown}</>;
  const name = [person.name?.firstName, person.name?.lastName].join(' ').trim();
  return <RecordLink kind="person" id={person.id} name={name || unknown} />;
};

const OriginalAuthor = ({ post }: { post: Original }) => {
  const { t, restricted, unknown } = usePriceLabels();
  const url = safeUrl(post.authorLink?.primaryLinkUrl);
  if (post.authorLink === undefined) return <>{restricted}</>;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{t('صفحة الناشر ↗', 'Author profile ↗')}</a> : <>{unknown}</>;
};

const PriceHistory = ({ data }: { data: Sources }) => {
  const { en, t, source, stage, date, restricted, recorder } = usePriceLabels();
  const { quotes, originals, deals, promotions, home, listing } = data;
  const sale = listing.dealType === 'SALE';
  return (
    <div data-testid="price-history" style={{ maxHeight: '45vh', overflowY: 'auto' }} tabIndex={0}>
      <div>{t('الظهور يعني سعر حد أعلنه أو قاله لنفس العقار، وده لوحده مش دليل إن العقد اتكتب. الأسعار هنا تخص', 'A sighting is an advertised or quoted price for the same property. It does not confirm a signed contract. Prices here cover')} {sale ? t('البيع', 'sales') : t('الإيجار الشهري', 'monthly rent')} {t('بس.', 'only.')}</div>
      {!home ? <div>{t('محتاجين عقار مربوط بالعرض عشان نجيب تاريخه.', 'Link a property to see its price history.')}</div> : quotes === null ?
        <div>{t('تاريخ الأسعار', 'Price history')} {restricted}</div> : !quotes.length ? <div>{t('مفيش أسعار مربوطة بالعقار ده.', 'No prices linked to this property.')}</div> : null}
      {quotes?.map((quote) => {
        const math = calculation(quote.price, quote.priceUnit, home?.sizeM2 ?? null);
        const posts = originals?.filter((post) => post.sightingId === quote.id);
        return (
          <div key={quote.id} style={section}>
            <div style={row}>
              <strong>{source[quote.source] || t('مصدر مش معروف', 'Unknown source')}</strong>
              <span>{t('تاريخ الرصد ·', 'Observed on ·')} {date(quote.seenAt)}</span>
              <RecordLink kind="sighting" {...quote} />
            </div>
            <div style={row}>
              <strong>{exact(quote.price, en)} {widgetLabel(math.label, en)}</strong>
              {math.formula && <bdi dir="ltr">{math.formula}</bdi>}
              {math.result && widgetLabel(math.result, en)}
            </div>
            {(quote.source === 'FACEBOOK_GROUP' || quote.postUrl?.primaryLinkUrl) && (
              <div data-testid={`sighting-attribution-${quote.id}`} style={{ overflowWrap: 'anywhere' }}>
                <div>{t('صاحب المنشور حسب الرصد ·', 'Author according to the sighting ·')} <PersonLink person={quote.poster} /></div>
                <div>{t('سجّل الرصد ·', 'Sighting recorded by ·')} <bdi>{recorder(quote.createdBy)}</bdi> · {t('تاريخ التسجيل ·', 'Recorded on ·')} {quote.recordedAt === undefined ? restricted : date(quote.recordedAt)}</div>
                <External link={quote.postUrl?.primaryLinkUrl} />
              </div>
            )}
            {quote.source === 'FACEBOOK_GROUP' && (
              <div>{!posts ? t(`البوست الأصلي ${restricted}`, `Original post ${restricted}`) : !posts.length ? t('مفيش بوست أصلي مربوط بالسعر', 'No original post linked to this price') : t('السعر المستخرج من بوست الجروب', 'Price extracted from the group post')}</div>
            )}
            {posts?.map((post) => (
              <div key={post.id}>
                {t('البوست الأصلي · اتنشر', 'Original post · Published')} {date(post.postedAt)} · <RecordLink kind="groupPost" {...post} />
                <div>{t('ناشر البوست الأصلي ·', 'Original post author ·')} <OriginalAuthor post={post} /></div>
                <div><bdi>{post.text || t('النص مش متاح', 'Text unavailable')}</bdi></div>
              </div>
            ))}
          </div>
        );
      })}
      <div style={section}>
        <strong>{t('الصفقات المرتبطة بالعرض', 'Deals linked to this listing')}</strong> {t('· شوف المرحلة عشان تعرف إذا كان العقد اتكتب', '· Check the stage to see if the contract was signed')}
        {!deals ? <div>{t('تفاصيل الصفقات مش متاحة بصلاحياتك', 'You do not have access to deal details')}</div> : !deals.length ? <div>{t('مفيش صفقات مربوطة', 'No linked deals')}</div> : null}
        {deals?.map((deal) => (
          <div key={deal.id} style={{ marginBlock: 6 }}>
            <div style={row}>
              <strong>{stage[deal.stage] || t('المرحلة مش معروفة', 'Unknown stage')}</strong>
              {date(deal.agreedAt)}
              <RecordLink kind="deal" {...deal} />
            </div>
            <div>{sale && ['CONTRACT_SIGNED', 'CLOSED'].includes(deal.stage) ? t('اتباع بكام', 'Sale price') : sale ? t('قيمة الاتفاق', 'Agreed value') : t('الإيجار الشهري', 'Monthly rent')} · <strong>{exact(deal.soldPrice, en)}</strong></div>
            <div>{t('السعر المطلوب وقت الصفقة ·', 'Asking price at the time of the deal ·')} {exact(deal.askingPrice, en)}</div>
          </div>
        ))}
      </div>
      <div style={section}>
        <strong>{t('تسويقنا للعرض', 'Our listing promotions')}</strong> {t('· مش سعر من مصدر تاني', '· No external quote')}
        {!promotions ? <div>{t('التسويق', 'Promotions')} {restricted}</div> : !promotions.length ? <div>{t('مفيش بوستات مربوطة', 'No linked posts')}</div> : null}
        {promotions?.map((post) => (
          <div key={post.id} style={row}>
            <RecordLink kind="post" {...post} /> {date(post.postedAt)} <External link={post.url?.primaryLinkUrl} />
          </div>
        ))}
      </div>
      <div>{t('الترشيحات عروض بنقترحها على مشتري، والمعاينات زيارات اتحددت أو تمت. ولا واحدة فيهم سعر بيع.', 'Offers are listings suggested to a buyer. Viewings are scheduled or completed visits. Neither establishes a sale price.')}</div>
      <div>{t('الروابط بتفتح في تبويب جديد. اقفله عشان ترجع لنفس المكان.', 'Links open in a new tab. Close it to return here.')}</div>
    </div>
  );
};

const EvidenceRow = ({ record }: { record: Group['rows'][number]['record'] }) => {
  const { en, t, source, stage, date, restricted } = usePriceLabels();
  const precision: Record<string, string> = {
    PROPERTY: t('العقار نفسه', 'Exact property'), STREET: t('الشارع', 'Street'), AREA: t('المنطقة', 'Area'), RING: t('النطاق', 'Zone'), UNKNOWN: t('مش معروف', 'Unknown'),
  };
  if (record.kind === 'deal') {
    const deal = record.item;
    return <div style={row}>
      <strong>{stage[deal.stage] || t('مرحلة غير معروفة', 'Unknown stage')}</strong>
      {date(deal.agreedAt)} {t('· قيمة الاتفاق', '· Agreed value')} {exact(deal.soldPrice, en)}
      <RecordLink kind="deal" {...deal} />
    </div>;
  }
  const q = record.item;
  return <>
    <div style={row}>
      <strong>{source[q.source] || t('مصدر مش معروف', 'Unknown source')}</strong>
      {date(q.seenAt)} · {q.source === 'OUR_DEAL' ? t('سعر منقول', 'Reported price') : t('سعر مطلوب', 'Asking price')} {exact(q.price, en)} {widgetLabel(unitLabel(q.priceUnit), en)}
      <RecordLink kind="sighting" {...q} />
    </div>
    <div>{t('دقة مكان الإعلان ·', 'Ad location precision ·')} {precision[q.locationPrecision ?? ''] || t('مش مسجّلة', 'Not recorded')} {q.sizeM2 && q.sizeM2 > 0 ? t(`· ${q.sizeM2} م²`, `· ${q.sizeM2} m²`) : ''}</div>
    {q.postUrl?.primaryLinkUrl && <External link={q.postUrl.primaryLinkUrl} />}
    {record.posts?.map((post) => <div key={post.id}>{t('البوست الأصلي ·', 'Original post ·')} <RecordLink kind="groupPost" {...post} /></div>)}
    {q.source === 'FACEBOOK_GROUP' && !record.posts?.length && <div>{record.posts ? t('مفيش بوست أصلي مربوط', 'No original post linked') : restricted}</div>}
  </>;
};

type Filter = 'all' | 'included' | 'excluded';
const ComparisonPanel = ({ result, area, sale, filter, setFilter }: {
  result: Comparisons; area: string | null; sale: boolean; filter: Filter; setFilter: (filter: Filter) => void;
}) => {
  const { en, t, date, restricted } = usePriceLabels();
  const filters: Record<Filter, string> = { all: t('الكل', 'All'), included: t('عقارات مشابهة', 'Similar properties'), excluded: t('سجلات مستبعدة', 'Excluded records') };
  const [selected, setSelected] = useState<string | null>(null);
  if (result.unavailable) {
    return <div data-testid="price-comparisons">{t('المقارنة', 'Comparison')} {restricted}{t('. راجع الأسعار مع حد عنده صلاحية.', '. Check prices with someone who has access.')}</div>;
  }
  const { records, distinct, subject, comparable, groups } = result;
  const visible = groups.map((group) => ({
    ...group,
    key: group.home?.id ?? group.rows[0].record.item.id,
    rows: group.rows.filter(({ exclusion }) => filter === 'all' || (filter === 'excluded') === Boolean(exclusion)),
  })).filter((group) => group.rows.length);
  return <div data-testid="price-comparisons" style={section}>
    <strong>{sale ? t('بيع', 'Sale') : t('إيجار شهري', 'Monthly rent')} · <bdi>{area}</bdi> {t('· السجلات المتاحة ليك', '· Records you can access')}</strong>
    {result.restricted && <div>{t('بعض المصادر', 'Some sources are')} {restricted}{t('. الأعداد دي جزئية.', '. Counts are partial.')}</div>}
    <div>{t('عدد السجلات', 'Records')} {records} {t('· عقارات محددة', '· Identified properties')} {distinct} {t('· سجلات العقار ده', '· Records for this property')} {subject}</div>
    {result.located && <strong>{t('عقارات تانية مشابهة', 'Other similar properties')} {comparable}</strong>}
    <div>{result.valuation?.range ? null : !result.located ? t('محتاجين نحدد منطقة العقار عشان ندور على عقارات مشابهة.', 'Set the property area to find similar properties.')
      : result.restricted ? t('المقارنة ناقصة. راجع باقي المصادر مع حد عنده صلاحية قبل التقدير.', 'Incomplete comparison. Check the remaining sources with someone who has access before estimating.')
      : comparable < 3
      ? t('البيانات مش كفاية لتقدير السوق. تكرار إعلان نفس العقار مش دليل على سعر المنطقة. دور على عقود لعقارات تانية مشابهة.', 'Insufficient data for a market estimate. Repeat ads for one property do not establish local prices. Look for contracts for other similar properties.')
      : t('ده عدد العقارات المشابهة بس. المطلوب غير البيع اللي تمّ فعلًا.', 'This count covers similar properties only. Asking prices can differ from completed sale prices.')}</div>
    <div>{t('بنعدّ كل عقار مرة واحدة لو النوع والتشطيب والمنطقة زي العرض وفرق المساحة في حدود ٢٥٪.', 'Each property counts once if its type, finish and area match and its size differs by no more than 25%.')}</div>
    <div style={row}>
      {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
        <button key={key} type="button" style={{ ...button, fontWeight: filter === key ? 700 : 400 }}
          aria-label={filter === key ? t(`${filters[key]}، الاختيار الحالي`, `${filters[key]}, currently selected`) : filters[key]}
          aria-pressed={filter === key} onClick={() => setFilter(key)}>{filters[key]}</button>
      ))}
    </div>
    <div style={{ maxHeight: '36vh', overflowY: 'auto' }} tabIndex={0} data-testid="comparison-list">
      {!visible.length && <div>{t('مفيش سجلات في الاختيار ده.', 'No records for this filter.')}</div>}
      {visible.map(({ home, rows, key, included }) => {
        const local = home || rows.some(({ record }) => record.kind === 'sighting' && record.item.areaId);
        const map = mapTarget(home, local ? area : null);
        const open = selected === key;
        const point = result.valuation?.points.find((item) => rows.some(({ record }) => record.kind === 'deal' && record.item.id === item.id));
        return <div key={key} style={section}>
          <button type="button" aria-expanded={open} style={{ ...button, maxWidth: '100%', overflowWrap: 'anywhere' }}
            onClick={() => setSelected(open ? null : key)}>
            <bdi>{home ? home.name || t('عقار من غير اسم', 'Unnamed property') : rows[0].record.item.name || t('سجل من غير عقار', 'Record without a property')}</bdi> · {rows.length} {t('سجل ·', rows.length === 1 ? 'record ·' : 'records ·')} {open ? t('إخفاء', 'Hide') : t('التفاصيل', 'Details')}
          </button>
          <div>{included && filter !== 'excluded' ? t('محسوب مرة واحدة · موافق لشروط المقارنة', 'Counted once · Meets comparison criteria') : widgetLabel(rows[0].exclusion ?? '', en)}</div>
          {point && home && <div><bdi>{area}</bdi> · {home.sizeM2} {t('م² ·', 'm² ·')} {widgetLabel(finishes[home.finishing ?? ''] ?? '', en)} {t('· اتفاق', '· Agreed')} {date(new Date(point.time).toISOString())}
            {' · '}{t('سعر المتر ≈', 'Price per m² ≈')} {point.rate.toLocaleString('en-US')} {t('جنيه · الوزن', 'EGP · Weight')} {point.weight.toFixed(4)} ·
            {open ? t('البيع المستخدم', 'Sale used') : <RecordLink kind="deal" id={point.id} name={t('البيع المستخدم', 'Sale used')} />}
          </div>}
          {open && <>
            <div style={row}>
              {home && <RecordLink kind="property" {...home} />}
              <bdi>{home?.street}</bdi> {home?.sizeM2 && home.sizeM2 > 0 ? t(`${home.sizeM2} م²`, `${home.sizeM2} m²`) : ''}
              {map && <a href={map.href} target="_blank" rel="noopener noreferrer">{widgetLabel(map.label, en)} ↗</a>}
            </div>
            {rows.map(({ record, exclusion }) => <div key={record.item.id} style={section}>
              <EvidenceRow record={record} />
              {!exclusion && result.valuation && record.kind === 'deal' && record.item.id !== point?.id &&
                <div>{t('خارج النطاق ·', 'Outside range ·')} {record.item.stage !== 'CLOSED' ? t('البيع لسه مخلصش', 'Sale incomplete') :
                  point && record.item.agreedAt && Date.parse(record.item.agreedAt) <= point.time ? t('حسبنا أحدث بيع مؤهّل لنفس العقار', 'Latest eligible sale for this property already counted') : t('تاريخ الاتفاق ناقص أو خارج آخر ١٨٠ يوم', 'Agreement date missing or outside the past 180 days')}</div>}
              {exclusion && <div>{t('مستبعد ·', 'Excluded ·')} {widgetLabel(exclusion, en)}</div>}
            </div>)}
          </>}
        </div>;
      })}
    </div>
    {result.canReviewDeals && <div>
      {t('صفقة في الدفتر من غير عقار؟', 'Deal missing a property link?')} <a href="/objects/deals" target="_blank" rel="noopener noreferrer">{t('راجع الصفقات واربطها ↗', 'Review and link deals ↗')}</a>
    </div>}
    <div>{t('لو الربط غلط، افتح السجل وعدّل «العقار» لو عندك صلاحية. اقفل التبويب وادوس «تحديث» هنا.', 'If the link is wrong, open the record and edit Property if you have permission. Close the tab and select Refresh here.')}</div>
  </div>;
};

type Card = { sources: Sources; reference?: Reference | null; comparisons?: Comparisons | null };

export const Summary = ({ question, data, reload, comparisons, reference }: {
  question?: string; data: Sources; reference?: Reference | null; reload: () => void; comparisons?: Comparisons | null;
}) => {
  const { en, t, dir, date, recorder } = usePriceLabels();
  const status: Record<string, string> = {
    AVAILABLE: t('متاح', 'Available'), RESERVED: t('محجوز', 'Reserved'), SOLD: t('اتباع', 'Sold'), WITHDRAWN: t('اتسحب', 'Withdrawn'), UNCONFIRMED: t('محتاج تأكيد', 'Needs confirmation'),
  };
  const toggle = useRef<HTMLButtonElement>(null);
  const areaToggle = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const { listing, home, area } = data;
  const [areaSelected, setAreaSelected] = useState(false);
  const brief = callBrief(data, reference, comparisons);
  const { signed, signedIssue, signedDelta, areaDelta, ask, valuation } = brief;
  const showArea = !signed || (areaSelected && areaDelta !== null);
  const delta = showArea ? areaDelta : signedDelta;
  const issues = {
    restricted: t('راجع العقد مع حد عنده صلاحية.', 'Ask someone with access to check the contract.'),
    missing: t('مفيش عقد موقّع مرتبط بالعرض.', 'No signed contract linked to this offer.'),
    conflict: t('راجع ربط العقود بالعقار والعرض قبل المقارنة.', 'Check the contract links to the property and offer before comparing.'),
    price: t('راجع المبلغ والعملة في العقد.', 'Check the amount and currency on the contract.'),
  };
  return (
    <div
      dir={dir}
      style={{ direction: dir, padding: 12, overflowWrap: 'anywhere', lineHeight: 1.6 }}
      data-testid="price-sources"
      onKeyDown={(event) => {
        if ((!expanded && !auditOpen) || event.key !== 'Escape' || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        if (auditOpen) {
          setAuditOpen(false);
          areaToggle.current?.focus?.();
        } else {
          setExpanded(false);
          toggle.current?.focus?.();
        }
      }}
    >
      <div data-testid="buyer-brief">
        <SpokenAnswer question={question} listing={listing} brief={brief} />
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 20, rowGap: 10, marginBlock: 12 }}>
          <div style={{ flex: '1.3 1 305px', minWidth: 0 }}>
            {signed && areaDelta !== null && <SourceSwitch area={showArea} change={(next) => { setAreaSelected(next); setAuditOpen(false); }} />}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', paddingBlock: 8, borderBlock: '1px solid #94a3b899' }}>
              <button ref={toggle} type="button" data-testid="price-toggle" aria-expanded={expanded}
                style={{ ...button, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', fontSize: 'inherit', lineHeight: 'inherit', background: '#eaf6f3', border: 0, textAlign: 'start', overflowWrap: 'anywhere' }}
                onClick={() => { setAuditOpen(false); setExpanded(!expanded); }}>
                <div style={{ minHeight: '3.2em' }}>{t('السعر المطلوب في العرض', 'Listing asking price')}</div>
                <strong style={amountStyle}>{exact(listing.askingPrice, en)}</strong>
                <div>{date(listing.lastConfirmedAt)}</div>
                {expanded ? t('رجوع للعرض', 'Back to listing') : t('ليه السعر ده؟', 'Why this price?')}
              </button>
              <div style={{ padding: '6px 10px', borderInlineStart: '1px solid #94a3b8' }}>
                {!showArea && signed ? <>
                  <div style={{ minHeight: '3.2em' }}>{t('المبلغ في العقد', 'Signed amount')}</div>
                  <strong style={amountStyle}>{exact(signed.soldPrice, en)}</strong>
                  <div>{date(signed.agreedAt)}</div>
                  <a data-testid="signed-evidence" href={'/object/deal/' + signed.id} target="_blank" rel="noopener noreferrer">{t('افتح العقد الموقّع', 'Open signed deal')}</a>
                </> : reference?.total && reference.total > 0 && listing.dealType === 'SALE' ? <>
                  <div style={{ minHeight: '3.2em' }}>{t('مرجع المساحة', 'Area reference')}</div>
                  <strong style={amountStyle}>{reference.total.toLocaleString('en-US')} {t('جنيه', 'EGP')}</strong>
                  {area?.id && <RecordLink kind="area" id={area.id} name={area.name || t('المنطقة', 'Area')} />}
                </> : valuation?.range ? <>
                  <div style={{ minHeight: '3.2em' }}>{t('بيوع مشابهة', 'Comparable sales')}</div>
                  <strong data-testid="brief-range" style={amountStyle}>
                    <bdi dir="ltr">{valuation.range.low.toLocaleString('en-US')}–{valuation.range.high.toLocaleString('en-US')}</bdi> {t('جنيه', 'EGP')}
                  </strong>
                  {t('عدد العقارات التانية · ', 'Other properties · ')}{valuation.points.length}
                </> : t('مفيش مبلغ للمقارنة. راجع المصدر والصلاحيات.', 'No comparison amount. Check the source and your access.')}
              </div>
            </div>
            {delta !== null && <Difference delta={delta} area={showArea} />}
            {signedIssue && <div>{issues[signedIssue]}</div>}
            {reference && (reference.total !== null || expanded || !valuation?.range) && <div hidden={!showArea} style={{ display: showArea ? 'block' : 'none' }}>
              <AreaReference reference={reference} size={home?.sizeM2 ?? null}
                open={auditOpen} onToggle={() => { setAreaSelected(true); setAuditOpen(!auditOpen); }} toggle={areaToggle} />
            </div>}
            {valuation && <OwnerAnswer evidence={valuation} ask={ask} size={home?.sizeM2 ?? null} expanded={expanded} />}
            {comparisons && !comparisons.unavailable && !comparisons.restricted && comparisons.subject > 0 &&
              <div>{t('سجلات العقار ده مع العرض · ', 'Records for this property including the offer · ')}{comparisons.subject + 1}{t('، مفيش واحد منها يتحسب كبيع لعقار تاني.', '. None counts as a sale of another property.')}</div>}
            {!valuation && listing.dealType === 'SALE' && <div>{t('النطاق مش متاح. راجع المنطقة وصلاحيات أسعار البيع.', 'Range unavailable. Check the area and access to sale prices.')}</div>}
          </div>
          <div style={{ flex: '1 1 232px', minWidth: 0 }}>
            <strong>{t('العقار', 'Property')}</strong>
            {home ? <>
              <div><RecordLink kind="property" {...home} /></div>
              <SavedType home={home} />
              <bdi>{[area?.name, home.street].filter(Boolean).join(t('، ', ', ')) || t('الموقع مش متاح', 'Location unavailable')}</bdi>
              <div>{home.sizeM2 && home.sizeM2 > 0 ? t(home.sizeM2 + ' م²', home.sizeM2 + ' m²') : t('المساحة مش مسجّلة', 'Size not recorded')}
                {home.finishing && finishes[home.finishing] && ' · ' + widgetLabel(finishes[home.finishing], en)}</div>
            </> : listing.propertyId ? t(' · العقار مش متاح', ' · Property unavailable') : t(' · لسه مش مربوط بعقار', ' · No property linked yet')}
            <div style={section}>
              <strong>{listing.dealType === 'SALE' ? t('عرض بيع', 'Sale offer') : t('عرض إيجار شهري', 'Monthly rental offer')}</strong>
              <div><RecordLink kind="listing" {...listing} /></div>
              {t('الحالة المسجّلة · ', 'Saved status · ')}{status[listing.status] || t('مش معروف', 'Unknown')}
              <div>{t('آخر تأكيد · ', 'Last confirmed · ')}{date(listing.lastConfirmedAt)}</div>
              <Terms listing={listing} />
            </div>
            <div data-testid="listing-attribution" style={section}>
              <div>{t('مين جاب العرض للمكتب؟', 'Introduced by ·')} <PersonLink person={listing.sourcedBy} /></div>
              <div>{t('مالك العقار ·', 'Property owner ·')} <PersonLink person={listing.owner} /></div>
              <div>{t('سجّل العرض ·', 'Listing recorded by ·')} <bdi>{recorder(listing.createdBy)}</bdi></div>
            </div>
          </div>
        </div>
        <div style={row}>
          <button type="button" style={{ ...button, minHeight: 44 }} onClick={reload}>{t('تحديث', 'Refresh')}</button>
          {t('بعد أي تعديل حدّث العرض قبل ما تقول السعر.', 'Refresh after edits before quoting.')}
        </div>
        <PriceHelp />
      </div>
      {expanded && (
        <>
          {comparisons && <ComparisonPanel filter={filter} setFilter={setFilter} result={comparisons} area={area?.name ?? null} sale={listing.dealType === 'SALE'} />}
          {comparisons === null && <div>{t('المقارنة مش متاحة. راجع ربط العرض بالعقار وصلاحية قراءة الأسعار.', 'Comparison unavailable. Check the property link and your permission to read prices.')}</div>}
          <div>{t('تاريخ العرض', 'Listing date')} {date(listing.listedAt)}</div>
          <PriceHistory data={data} />
        </>
      )}
    </div>
  );
};

export const Load = ({ id, refreshCall, expected, question, onMatch }: {
  onMatch?: () => void;
  question?: string;
  id: string;
  refreshCall?: () => void;
  expected?: { dealType?: string; propertyId: string | null; total: Amount };
}) => {
  const { t, dir } = useOfficeLanguage();
  const [data, setData] = useState<Card | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => { setData(undefined); setFailed(false); setAttempt((n) => n + 1); };
  useEffect(() => {
    let active = true;
    callRoute<Card | { sources: null }>('/price-sources', { listingId: id, compare: true })
      .then((response) => { if (active) setData(response.sources ? response : null); })
      .catch(() => {
        if (!active) return;
        setFailed(true);
        setData(null);
      });
    return () => { active = false; };
  }, [id, attempt]);
  const listing = data?.sources.listing;
  const price = amount(listing?.askingPrice ?? null);
  const total = typeof price === 'number' && price <= 0 ? null : price;
  const matches = listing && listing.id === id && (!expected ||
    (expected.dealType === listing.dealType && expected.propertyId === listing.propertyId && expected.total === total));
  useEffect(() => {
    if (matches) onMatch?.();
  }, [matches, onMatch]);
  if (data === undefined) return <div dir={dir} style={{ direction: dir }} role="status">{t('بنحمّل الأسعار…', 'Loading prices…')}</div>;
  if (!data) return <div role="alert" dir={dir} style={{ direction: dir }}>{failed ? t('تعذر تحديث العرض. راجع الاتصال قبل ما تقول السعر.', 'Refresh failed. Check the connection before quoting.') : t('الأسعار مش متاحة دلوقتي.', 'Prices are currently unavailable.')} <button type="button" onClick={refreshCall ?? reload}>{t('جرّب تاني', 'Try again')}</button></div>;
  if (!matches) {
    return <div role="alert">{t('العرض اتغيّر. حدّث بيانات المكالمة قبل ما تقول السعر.', 'The offer changed. Refresh the call before quoting.')} <button type="button" onClick={refreshCall ?? reload}>{t('تحديث', 'Refresh')}</button></div>;
  }
  return <Summary question={question} data={data.sources} comparisons={data.comparisons} reference={data.reference} reload={refreshCall ?? reload} />;
};

const PriceSources = () => {
  const id = useRecordId();
  return id ? <Load key={id} id={id} /> : null;
};

export default defineFrontComponent({
  universalIdentifier: PRICE_SOURCES_FRONT_COMPONENT,
  name: 'price-sources-front-component',
  description: 'السعر المطلوب ومصادر الأسعار لنفس العقار',
  component: PriceSources,
});
