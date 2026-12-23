import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { PRICE_SOURCES_FRONT_COMPONENT } from 'src/ids';
import { calculation, exact, safeUrl } from 'src/pricing/display';
import { type Sources } from 'src/pricing/read';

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
              <span>{date(quote.seenAt)}</span>
              <RecordLink kind="sighting" {...quote} />
            </div>
            <div style={row}>
              <strong>{exact(quote.price)} {math.label}</strong>
              {math.formula && <bdi dir="ltr">{math.formula}</bdi>}
              {math.result}
            </div>
            {(quote.source === 'FACEBOOK_GROUP' || quote.postUrl?.primaryLinkUrl) && (
              <External link={quote.postUrl?.primaryLinkUrl} />
            )}
            {quote.source === 'FACEBOOK_GROUP' && (
              <div>{!posts ? `البوست الأصلي ${restricted}` : !posts.length ? 'مفيش بوست أصلي مربوط بالسعر' : 'السعر المستخرج من بوست الجروب'}</div>
            )}
            {posts?.map((post) => (
              <div key={post.id}>
                البوست الأصلي · {date(post.postedAt)} · <RecordLink kind="groupPost" {...post} />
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

export const Summary = ({ data, reload }: { data: Sources; reload: () => void }) => {
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { listing, home, area } = data;
  return (
    <div
      dir="rtl"
      style={{ direction: 'rtl', padding: 12, overflowWrap: 'anywhere', lineHeight: 1.6 }}
      data-testid="price-sources"
      onKeyDown={(event) => {
        if (!expanded || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        // The worker renderer may expose only a serialized element, without a native focus method.
        toggle.current?.focus?.();
      }}
    >
      <div>العرض (إعلاننا) · <strong><bdi>{listing.name || 'من غير اسم'}</bdi></strong> · {listing.dealType === 'SALE' ? 'بيع' : 'إيجار شهري'}</div>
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
          onClick={() => setExpanded(!expanded)}>
          السعر المطلوب في العرض · <strong>{exact(listing.askingPrice)}</strong> · {expanded ? 'رجوع للعرض' : 'ليه السعر ده؟'}
        </button>
        <button type="button" style={button} onClick={reload}>تحديث</button>
      </div>
      <div>الأسعار والمصادر وقت آخر تحديث. لو عدّلت العرض، اضغط تحديث قبل ما تقول السعر للعميل.</div>
      <div>التوفر · {status[listing.status] || 'مش معروف'} · آخر تأكيد {date(listing.lastConfirmedAt)}</div>
      <div>تقدير السوق · تاريخ عقار واحد مش كفاية. لازم نقارن بعقارات تانية مشابهة.</div>
      {expanded && (
        <>
          <div>تاريخ العرض {date(listing.listedAt)}</div>
          <PriceHistory data={data} />
        </>
      )}
    </div>
  );
};

const Load = ({ id }: { id: string }) => {
  const [data, setData] = useState<Sources | null>();
  const [attempt, setAttempt] = useState(0);
  const reload = () => { setData(undefined); setAttempt(attempt + 1); };
  useEffect(() => {
    let active = true;
    callRoute<{ sources: Sources | null }>('/price-sources', { listingId: id })
      .then(({ sources }) => { if (active) setData(sources); })
      .catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [id, attempt]);
  if (data === undefined) return <div dir="rtl" style={{ direction: 'rtl' }}>بنحمّل الأسعار…</div>;
  if (!data) return <div dir="rtl" style={{ direction: 'rtl' }}>الأسعار مش متاحة دلوقتي. <button type="button" onClick={reload}>جرّب تاني</button></div>;
  return <Summary data={data} reload={reload} />;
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
