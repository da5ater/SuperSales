import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { FINISHINGS } from 'src/fields/finishings';
import { AreaReference, OwnerAnswer } from 'src/front-components/price-explanation';
import { egpAmount } from 'src/jobs/api';
import { type Reference } from 'src/pricing/reference';
import { callRoute } from 'src/front-components/app-route';
import { PRICE_SOURCES_FRONT_COMPONENT } from 'src/ids';
import { type Comparisons, type Group } from 'src/pricing/comparisons';
import { calculation, exact, mapTarget, safeUrl, unitLabel } from 'src/pricing/display';
import { type Contact, type Original, type Sources } from 'src/pricing/read';

const finishes: Record<string, string> = Object.fromEntries(FINISHINGS.map(([key, label]) => [key, label]));
const source: Record<string, string> = {
  OWNER: 'المالك', OTHER_OFFICE: 'مكتب تاني', FACEBOOK_GROUP: 'جروب فيسبوك',
  SIGN: 'يافطة', OUR_DEAL: 'صفقة لينا', REFERRAL: 'حد رشّح لنا العقار',
};
const stage: Record<string, string> = {
  AGREED: 'اتفقنا', CONTRACT_SIGNED: 'اتكتب العقد', CLOSED: 'خلصت', FELL_THROUGH: 'اتفركشت',
};
const status: Record<string, string> = {
  AVAILABLE: 'متاح', RESERVED: 'محجوز', SOLD: 'اتباع', WITHDRAWN: 'اتسحب', UNCONFIRMED: 'محتاج تأكيد',
};
const date = (value: string | null) => value
  ? new Date(value).toLocaleDateString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' })
  : 'التاريخ مش مسجّل';
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const button = { cursor: 'pointer', border: '1px solid #99c2bd', background: '#edf8f7', color: '#124942', borderRadius: 6, padding: '6px 10px', fontSize: 14 };
const section = { borderTop: '1px solid #94a3b866', paddingBlock: 8 };
const restricted = 'مش متاح بصلاحياتك';

const RecordLink = ({ kind, id, name }: { kind: string; id: string; name: string | null }) => (
  <a href={`/object/${kind}/${id}`} target="_blank" rel="noopener noreferrer">
    <bdi>{name || 'افتح السجل'}</bdi> ↗
  </a>
);
const External = ({ link }: { link: string | null | undefined }) => {
  const url = safeUrl(link);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">افتح البوست ↗</a> : <span>مفيش رابط متاح</span>;
};

const PersonLink = ({ person }: { person?: Contact | null }) => {
  if (person === undefined) return <>{restricted}</>;
  if (!person) return <>مش معروف</>;
  const name = [person.name?.firstName, person.name?.lastName].join(' ').trim();
  return <RecordLink kind="person" id={person.id} name={name || 'مش معروف'} />;
};

const recorder = (actor: Sources['listing']['createdBy']) =>
  actor === undefined ? restricted : actor?.name?.trim() || 'مش معروف';

const OriginalAuthor = ({ post }: { post: Original }) => {
  const url = safeUrl(post.authorLink?.primaryLinkUrl);
  if (post.authorLink === undefined) return <>{restricted}</>;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">صفحة الناشر ↗</a> : <>مش معروف</>;
};

const PriceHistory = ({ data }: { data: Sources }) => {
  const { quotes, originals, deals, promotions, home, listing } = data;
  const sale = listing.dealType === 'SALE';
  return (
    <div data-testid="price-history" style={{ maxHeight: '45vh', overflowY: 'auto' }} tabIndex={0}>
      <div>الظهور يعني سعر حد أعلنه أو قاله لنفس العقار، وده لوحده مش دليل إن العقد اتكتب. الأسعار هنا تخص {sale ? 'البيع' : 'الإيجار الشهري'} بس.</div>
      {!home ? <div>محتاجين عقار مربوط بالعرض عشان نجيب تاريخه.</div> : quotes === null ?
        <div>تاريخ الأسعار {restricted}</div> : !quotes.length ? <div>مفيش أسعار مربوطة بالعقار ده.</div> : null}
      {quotes?.map((quote) => {
        const math = calculation(quote.price, quote.priceUnit, home?.sizeM2 ?? null);
        const posts = originals?.filter((post) => post.sightingId === quote.id);
        return (
          <div key={quote.id} style={section}>
            <div style={row}>
              <strong>{source[quote.source] || 'مصدر مش معروف'}</strong>
              <span>تاريخ الرصد · {date(quote.seenAt)}</span>
              <RecordLink kind="sighting" {...quote} />
            </div>
            <div style={row}>
              <strong>{exact(quote.price)} {math.label}</strong>
              {math.formula && <bdi dir="ltr">{math.formula}</bdi>}
              {math.result}
            </div>
            {(quote.source === 'FACEBOOK_GROUP' || quote.postUrl?.primaryLinkUrl) && (
              <div data-testid={`sighting-attribution-${quote.id}`} style={{ overflowWrap: 'anywhere' }}>
                <div>صاحب المنشور حسب الرصد · <PersonLink person={quote.poster} /></div>
                <div>سجّل الرصد · <bdi>{recorder(quote.createdBy)}</bdi> · تاريخ التسجيل · {quote.recordedAt === undefined ? restricted : date(quote.recordedAt)}</div>
                <External link={quote.postUrl?.primaryLinkUrl} />
              </div>
            )}
            {quote.source === 'FACEBOOK_GROUP' && (
              <div>{!posts ? `البوست الأصلي ${restricted}` : !posts.length ? 'مفيش بوست أصلي مربوط بالسعر' : 'السعر المستخرج من بوست الجروب'}</div>
            )}
            {posts?.map((post) => (
              <div key={post.id}>
                البوست الأصلي · اتنشر {date(post.postedAt)} · <RecordLink kind="groupPost" {...post} />
                <div>ناشر البوست الأصلي · <OriginalAuthor post={post} /></div>
                <div><bdi>{post.text || 'النص مش متاح'}</bdi></div>
              </div>
            ))}
          </div>
        );
      })}
      <div style={section}>
        <strong>الصفقات المرتبطة بالعرض</strong> · شوف المرحلة عشان تعرف إذا كان العقد اتكتب
        {!deals ? <div>تفاصيل الصفقات مش متاحة بصلاحياتك</div> : !deals.length ? <div>مفيش صفقات مربوطة</div> : null}
        {deals?.map((deal) => (
          <div key={deal.id} style={{ marginBlock: 6 }}>
            <div style={row}>
              <strong>{stage[deal.stage] || 'المرحلة مش معروفة'}</strong>
              {date(deal.agreedAt)}
              <RecordLink kind="deal" {...deal} />
            </div>
            <div>{sale && ['CONTRACT_SIGNED', 'CLOSED'].includes(deal.stage) ? 'اتباع بكام' : sale ? 'قيمة الاتفاق' : 'الإيجار الشهري'} · <strong>{exact(deal.soldPrice)}</strong></div>
            <div>السعر المطلوب وقت الصفقة · {exact(deal.askingPrice)}</div>
          </div>
        ))}
      </div>
      <div style={section}>
        <strong>تسويقنا للعرض</strong> · مش سعر من مصدر تاني
        {!promotions ? <div>التسويق {restricted}</div> : !promotions.length ? <div>مفيش بوستات مربوطة</div> : null}
        {promotions?.map((post) => (
          <div key={post.id} style={row}>
            <RecordLink kind="post" {...post} /> {date(post.postedAt)} <External link={post.url?.primaryLinkUrl} />
          </div>
        ))}
      </div>
      <div>الترشيحات عروض بنقترحها على مشتري، والمعاينات زيارات اتحددت أو تمت. ولا واحدة فيهم سعر بيع.</div>
      <div>الروابط بتفتح في تبويب جديد. اقفله عشان ترجع لنفس المكان.</div>
    </div>
  );
};

const precision: Record<string, string> = {
  PROPERTY: 'العقار نفسه', STREET: 'الشارع', AREA: 'المنطقة', RING: 'النطاق', UNKNOWN: 'مش معروف',
};

const EvidenceRow = ({ record }: { record: Group['rows'][number]['record'] }) => {
  if (record.kind === 'deal') {
    const deal = record.item;
    return <div style={row}>
      <strong>{stage[deal.stage] || 'مرحلة غير معروفة'}</strong>
      {date(deal.agreedAt)} · قيمة الاتفاق {exact(deal.soldPrice)}
      <RecordLink kind="deal" {...deal} />
    </div>;
  }
  const q = record.item;
  return <>
    <div style={row}>
      <strong>{source[q.source] || 'مصدر مش معروف'}</strong>
      {date(q.seenAt)} · {q.source === 'OUR_DEAL' ? 'سعر منقول' : 'سعر مطلوب'} {exact(q.price)} {unitLabel(q.priceUnit)}
      <RecordLink kind="sighting" {...q} />
    </div>
    <div>دقة مكان الإعلان · {precision[q.locationPrecision ?? ''] || 'مش مسجّلة'} {q.sizeM2 && q.sizeM2 > 0 ? `· ${q.sizeM2} م²` : ''}</div>
    {q.postUrl?.primaryLinkUrl && <External link={q.postUrl.primaryLinkUrl} />}
    {record.posts?.map((post) => <div key={post.id}>البوست الأصلي · <RecordLink kind="groupPost" {...post} /></div>)}
    {q.source === 'FACEBOOK_GROUP' && !record.posts?.length && <div>{record.posts ? 'مفيش بوست أصلي مربوط' : restricted}</div>}
  </>;
};

const filters = { all: 'الكل', included: 'عقارات مشابهة', excluded: 'سجلات مستبعدة' };
type Filter = keyof typeof filters;
const ComparisonPanel = ({ result, area, sale, filter, setFilter }: {
  result: Comparisons; area: string | null; sale: boolean; filter: Filter; setFilter: (filter: Filter) => void;
}) => {
  const [selected, setSelected] = useState<string | null>(null);
  if (result.unavailable) {
    return <div data-testid="price-comparisons">المقارنة {restricted}. راجع الأسعار مع حد عنده صلاحية.</div>;
  }
  const { records, distinct, subject, comparable, groups } = result;
  const visible = groups.map((group) => ({
    ...group,
    key: group.home?.id ?? group.rows[0].record.item.id,
    rows: group.rows.filter(({ exclusion }) => filter === 'all' || (filter === 'excluded') === Boolean(exclusion)),
  })).filter((group) => group.rows.length);
  return <div data-testid="price-comparisons" style={section}>
    <strong>{sale ? 'بيع' : 'إيجار شهري'} · {area} · السجلات المتاحة ليك</strong>
    {result.restricted && <div>بعض المصادر {restricted}. الأعداد دي جزئية.</div>}
    <div>عدد السجلات {records} · عقارات محددة {distinct} · سجلات العقار ده {subject}</div>
    {result.located && <strong>عقارات تانية مشابهة {comparable}</strong>}
    <div>{result.valuation?.range ? null : !result.located ? 'محتاجين نحدد منطقة العقار عشان ندور على عقارات مشابهة.'
      : result.restricted ? 'المقارنة ناقصة. راجع باقي المصادر مع حد عنده صلاحية قبل التقدير.'
      : comparable < 3
      ? 'البيانات مش كفاية لتقدير السوق. تكرار إعلان نفس العقار مش دليل على سعر المنطقة. دور على عقود لعقارات تانية مشابهة.'
      : 'ده عدد العقارات المشابهة بس. المطلوب غير البيع اللي تمّ فعلًا.'}</div>
    <div>بنعدّ كل عقار مرة واحدة لو النوع والتشطيب والمنطقة زي العرض وفرق المساحة في حدود ٢٥٪.</div>
    <div style={row}>
      {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
        <button key={key} type="button" style={{ ...button, fontWeight: filter === key ? 700 : 400 }}
          aria-label={filter === key ? `${filters[key]}، الاختيار الحالي` : filters[key]}
          aria-pressed={filter === key} onClick={() => setFilter(key)}>{filters[key]}</button>
      ))}
    </div>
    <div style={{ maxHeight: '36vh', overflowY: 'auto' }} tabIndex={0} data-testid="comparison-list">
      {!visible.length && <div>مفيش سجلات في الاختيار ده.</div>}
      {visible.map(({ home, rows, key, included }) => {
        const local = home || rows.some(({ record }) => record.kind === 'sighting' && record.item.areaId);
        const map = mapTarget(home, local ? area : null);
        const open = selected === key;
        const point = result.valuation?.points.find((item) => rows.some(({ record }) => record.kind === 'deal' && record.item.id === item.id));
        return <div key={key} style={section}>
          <button type="button" aria-expanded={open} style={{ ...button, maxWidth: '100%', overflowWrap: 'anywhere' }}
            onClick={() => setSelected(open ? null : key)}>
            {home ? home.name || 'عقار من غير اسم' : rows[0].record.item.name || 'سجل من غير عقار'} · {rows.length} سجل · {open ? 'إخفاء' : 'التفاصيل'}
          </button>
          <div>{included && filter !== 'excluded' ? 'محسوب مرة واحدة · موافق لشروط المقارنة' : rows[0].exclusion}</div>
          {point && home && <div>{area} · {home.sizeM2} م² · {finishes[home.finishing ?? '']} · اتفاق {date(new Date(point.time).toISOString())}
            {' · '}سعر المتر ≈ {point.rate.toLocaleString('en-US')} جنيه · الوزن {point.weight.toFixed(4)} ·
            {open ? 'البيع المستخدم' : <RecordLink kind="deal" id={point.id} name="البيع المستخدم" />}
          </div>}
          {open && <>
            <div style={row}>
              {home && <RecordLink kind="property" {...home} />}
              {home?.street} {home?.sizeM2 && home.sizeM2 > 0 ? `${home.sizeM2} م²` : ''}
              {map && <a href={map.href} target="_blank" rel="noopener noreferrer">{map.label} ↗</a>}
            </div>
            {rows.map(({ record, exclusion }) => <div key={record.item.id} style={section}>
              <EvidenceRow record={record} />
              {!exclusion && result.valuation && record.kind === 'deal' && record.item.id !== point?.id &&
                <div>خارج النطاق · {record.item.stage !== 'CLOSED' ? 'البيع لسه مخلصش' :
                  point && record.item.agreedAt && Date.parse(record.item.agreedAt) <= point.time ? 'حسبنا أحدث بيع مؤهّل لنفس العقار' : 'تاريخ الاتفاق ناقص أو خارج آخر ١٨٠ يوم'}</div>}
              {exclusion && <div>مستبعد · {exclusion}</div>}
            </div>)}
          </>}
        </div>;
      })}
    </div>
    {result.canReviewDeals && <div>
      صفقة في الدفتر من غير عقار؟ <a href="/objects/deals" target="_blank" rel="noopener noreferrer">راجع الصفقات واربطها ↗</a>
    </div>}
    <div>لو الربط غلط، افتح السجل وعدّل «العقار» لو عندك صلاحية. اقفل التبويب وادوس «تحديث» هنا.</div>
  </div>;
};

type Card = { sources: Sources; reference?: Reference | null; comparisons?: Comparisons | null };

export const Summary = ({ data, reload, comparisons, reference, loading, failed }: {
  data: Sources; reference?: Reference | null; reload: () => void; comparisons?: Comparisons | null; loading: boolean; failed: boolean;
}) => {
  const toggle = useRef<HTMLButtonElement>(null);
  const areaToggle = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const { listing, home, area } = data;
  const ask = egpAmount(listing.askingPrice);
  const delta = ask !== null && ask > 0 && reference?.total && reference.total > 0 ? ask - reference.total : null;
  const valuation = comparisons && !comparisons.unavailable ? comparisons.valuation : null;
  return (
    <div
      dir="rtl"
      style={{ direction: 'rtl', padding: 12, overflowWrap: 'anywhere', lineHeight: 1.6 }}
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
      <div>العرض (إعلاننا) · <strong><bdi>{listing.name || 'من غير اسم'}</bdi></strong> · {listing.dealType === 'SALE' ? 'بيع' : 'إيجار شهري'}</div>
      <div data-testid="listing-attribution" style={{ overflowWrap: 'anywhere' }}>
        <div>مين جاب العرض للمكتب؟ <PersonLink person={listing.sourcedBy} /></div>
        <div>مالك العقار · <PersonLink person={listing.owner} /></div>
        <div>سجّل العرض · <bdi>{recorder(listing.createdBy)}</bdi></div>
      </div>
      <div style={row}>
        العقار (المكان على الطبيعة) · {home ? (
          <>
            <RecordLink kind="property" {...home} />
            <bdi>{[area?.name, home.street].filter(Boolean).join('، ') || 'الموقع مش متاح'}</bdi>
            <strong>{home.sizeM2 && home.sizeM2 > 0 ? `${home.sizeM2} م²` : 'المساحة مش مسجّلة'}</strong>
          </>
        ) : listing.propertyId ? 'العقار مش متاح' : 'لسه مش مربوط بعقار'}
      </div>
      <div style={row}>
        <button ref={toggle} type="button" style={button} data-testid="price-toggle" aria-expanded={expanded}
          onClick={() => {
            if (!expanded && comparisons === undefined && !loading) reload();
            setAuditOpen(false);
            setExpanded(!expanded);
          }}>
          السعر المطلوب في العرض · <strong>{exact(listing.askingPrice)}</strong> · {expanded ? 'رجوع للعرض' : 'ليه السعر ده؟'}
        </button>
        <button type="button" style={button} disabled={loading} onClick={() => { setAuditOpen(false); reload(); }}>تحديث</button>
      </div>
      <div>الأسعار والمصادر وقت آخر تحديث. لو عدّلت العرض، اضغط تحديث قبل ما تقول السعر للعميل.</div>
      <div>التوفر · {status[listing.status] || 'مش معروف'} · آخر تأكيد {date(listing.lastConfirmedAt)}</div>
      {failed && <div role="alert">التحديث ما تمّش. البيانات القديمة ممكن تكون اتغيّرت، جرّب تحديث تاني.</div>}
      {loading && <div role="status">بنراجع السجلات…</div>}
      {!loading && !failed && valuation && <OwnerAnswer evidence={valuation} ask={egpAmount(listing.askingPrice)} size={home?.sizeM2 ?? null} expanded={expanded} />}
      {!expanded && !valuation && <div>تقدير السوق · مفيش نطاق متاح. افتح السعر لمراجعة العقارات المشابهة.</div>}
      {!loading && !failed && delta !== null && <div data-testid="price-difference">
        فرق المطلوب عن مرجع المساحة · <strong style={{ background: delta > 0 ? '#fff4df' : '#e5faf4', color: delta > 0 ? '#8a350a' : '#07564a' }}>
          <bdi dir="ltr">{delta > 0 ? '+' : ''}{delta.toLocaleString('en-US')}</bdi> جنيه · {delta > 0 ? 'أعلى' : delta < 0 ? 'أقل' : 'مساوي'}
        </strong> · مش سعر بيع مؤكد
      </div>}
      {!loading && !failed && reference && <AreaReference reference={reference} size={home?.sizeM2 ?? null}
        open={auditOpen} onToggle={() => setAuditOpen(!auditOpen)} toggle={areaToggle} />}
      {expanded && (
        <>
          {comparisons && <ComparisonPanel filter={filter} setFilter={setFilter} result={comparisons} area={area?.name ?? null} sale={listing.dealType === 'SALE'} />}
          {comparisons === null && <div>المقارنة مش متاحة. راجع ربط العرض بالعقار وصلاحية قراءة الأسعار.</div>}
          <div>تاريخ العرض {date(listing.listedAt)}</div>
          <PriceHistory data={data} />
        </>
      )}
    </div>
  );
};

export const Load = ({ id }: { id: string }) => {
  const [data, setData] = useState<Card | null>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => { setLoading(true); setFailed(false); setAttempt((n) => n + 1); };
  useEffect(() => {
    let active = true;
    callRoute<Card | { sources: null }>('/price-sources', { listingId: id, compare: true })
      .catch(async () => {
        if (active) setFailed(true);
        return callRoute<Card | { sources: null }>('/price-sources', { listingId: id, compare: false });
      })
      .then((response) => { if (active) setData(response.sources ? response : null); })
      .catch(() => {
        if (!active) return;
        setFailed(true);
        setData((previous) => previous ?? null);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, attempt]);
  if (data === undefined) return <div dir="rtl" style={{ direction: 'rtl' }}>بنحمّل الأسعار…</div>;
  if (!data) return <div dir="rtl" style={{ direction: 'rtl' }}>الأسعار مش متاحة دلوقتي. <button type="button" onClick={reload}>جرّب تاني</button></div>;
  return <Summary data={data.sources} comparisons={data.comparisons} reference={data.reference} loading={loading} failed={failed} reload={reload} />;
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
