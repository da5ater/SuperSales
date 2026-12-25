import { useEffect, useState } from 'react';
import { Nurture } from 'src/front-components/nurture';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useSelectedRecordIds } from 'twenty-sdk/front-component';

import { BuyerPriority } from 'src/front-components/buyer-priority';
import { BuyerQuestion, CallPanel } from 'src/front-components/call-panel';
import { ContactPermission } from 'src/front-components/contact-permission';
import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { callRoute } from 'src/front-components/app-route';
import { BUYER_CONTEXT_FRONT_COMPONENT } from 'src/ids';
import { type Amount } from 'src/jobs/match';
import { type BuyerContext, type ContextAnswer, type OfferAction, type SaleChange } from 'src/logic-functions/buyer-context.logic-function';

const source: Record<string, string> = {
  AD: 'إعلان', POST: 'بوست', GROUP: 'جروب', PAGE_DM: 'رسالة للصفحة', DIRECT_OUTREACH: 'احنا كلمناه', REFERRAL: 'ترشيح', SIGN: 'يافطة', DAD: 'بابا',
};
const channel: Record<string, string> = { VIVIA: 'فيفيا', PHONE: 'تليفون', WHATSAPP: 'واتساب', MESSENGER: 'ماسنجر', IN_PERSON: 'مقابلة' };
const response = { WAITING: 'اتعرض ومستني رد', INTERESTED: 'مهتم', NOT_INTERESTED: 'مش مهتم' };
const callResult: Record<string, string> = { SPOKE: 'اتكلمنا', NO_ANSWER: 'مردش', CALL_BACK: 'نكلمه تاني', BOOKED: 'حجز معاد', WRONG_NUMBER: 'رقم غلط', ...response };
const fit = { EXACT: 'مناسب للطلب', OVER_BUDGET: 'فوق الميزانية', PRICE_UNKNOWN: 'السعر محتاج تأكيد', OTHER_CURRENCY: 'بعملة تانية' };
const payment = { CASH: 'كاش', INSTALLMENTS: 'تقسيط', EITHER: 'كاش أو تقسيط' };
const typeLabel = (key: string) => PROPERTY_TYPES.find(([value]) => value === key)?.[1];
const money = (value: Amount) => typeof value === 'number' ? `${value.toLocaleString('ar-EG')} جنيه` : value === 'FOREIGN' ? 'عملة تانية' : 'السعر مش معروف';
const date = (value: string) => new Date(value).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });

const section = { borderTop: '1px solid #94a3b866', paddingBlock: 10 } as const;
const button = { font: 'inherit', background: 'transparent', color: 'inherit', border: '1px solid #94a3b888', borderRadius: 6, cursor: 'pointer', padding: '2px 8px' };

type Request = BuyerContext['requests'][number];
type OfferControl = { onOffer?: (offer: OfferAction) => void };
const Comparison = ({ match, onOffer, inCall }: { inCall?: boolean; match: Request['matches'][number] } & OfferControl) => {
  const [confirm, setConfirm] = useState(false);
  const { listingId, previous } = match;
  const eligible = listingId && match.live && match.fit && (previous || match.status === 'NEW');
  const external = match.kind === 'sighting';
  const origin = external ? (match.source === 'OTHER_OFFICE' ? 'مكتب تاني' : 'فرصة خارجية') : 'عرض المكتب';
  const price = match.conflictingDealType
    ? (match.conflictingDealType === 'RENT' ? 'العرض للإيجار والطلب شراء' : 'العرض للبيع والطلب إيجار')
    : money(match.total);
  const status = match.proposal ? response[match.proposal] : {
    NEW: 'لسه مقترح', OFFERED: 'اتعرض حسب المطابقة', INTERESTED: 'مهتم حسب المطابقة', NOT_INTERESTED: 'مش مهتم حسب المطابقة', DISMISSED: 'اتشال',
  }[match.status];
  return (
    <div style={section} data-testid="buyer-comparison">
      <strong>{origin} · <bdi>{match.name || 'بدون اسم'}</bdi></strong>
      <div>{match.type ? typeLabel(match.type) : 'النوع مش معروف'} · <bdi>{match.area || 'المنطقة خارج الطلب أو مش معروفة'}</bdi> · {price}</div>
      <div>{external ? 'آخر ظهور' : 'آخر تعديل'} {date(match.date)}</div>
      <div>المطابقة · {match.live ? (match.fit ? fit[match.fit] : 'مش مطابق دلوقتي') : external ? 'ظهور قديم' : 'مش متاح'}</div>
      {match.reason && <div>{match.reason}</div>}
      <div>العرض والرد · <strong>{status}</strong>{!match.proposal && match.status === 'NEW' && ' · مفيش عرض مسجّل'}</div>
      {previous && <div>آخر عرض · {date(previous.proposedAt)}</div>}
      {onOffer && eligible && listingId && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBlock: 8 }}>
          {confirm ? (
            <>
              <span>عرضت <bdi>{match.name}</bdi>{previous ? ' تاني' : ''} في محادثة فعلًا؟ التسجيل مش هيبعت رسالة.</span>
              <button style={button} type="button" onClick={() => { setConfirm(false); onOffer({ matchId: match.id, listingId, previous }); }}>أيوه، سجّل العرض</button>
              <button style={button} type="button" onClick={() => setConfirm(false)}>إلغاء</button>
            </>
          ) : (
            <button style={button} type="button" onClick={() => setConfirm(true)}>{previous ? 'سجّل عرض تاني' : 'اتعرض عليها'}</button>
          )}
        </div>
      )}
      {external ? <div>اتأكد من المصدر إن العقار متاح وراجع السعر وشروط الدفع قبل ما تعرضه.</div> : null}
      {inCall ? <a href={'/object/match/' + match.id} target="_blank" rel="noopener noreferrer">افتح المطابقة ↗</a> :
      <button style={button} type="button" onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'match', objectRecordId: match.id })}>افتح المطابقة</button>}
    </div>
  );
};

const RequestCard = ({ request, onOffer }: { request: Request } & OfferControl) => {
  const [open, setOpen] = useState(true);
  const budget = [
    request.budgetMin !== null && `من ${money(request.budgetMin)}`,
    request.budgetMax !== null && `لحد ${money(request.budgetMax)}`,
  ].filter(Boolean).join(' ');
  return (
    <div style={section} data-testid="buyer-request">
      <button style={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '−' : '+'} <bdi>{request.name || 'طلب شغال'}</bdi>
      </button>
      <div>{request.dealType === 'SALE' ? 'شراء' : 'إيجار'} · {request.propertyTypes.map(typeLabel).join(' أو ') || 'أي نوع'} · <bdi>{request.areas.join(' أو ') || 'المنطقة مش مسجلة'}</bdi></div>
      <div>{budget || 'الميزانية مش مسجلة'} {request.dealType === 'RENT' ? 'شهريًا' : payment[request.paymentMode]}</div>
      {open ? (
        <div>
          {request.notes ? <div><bdi>{request.notes}</bdi></div> : null}
          {request.matches.length === 0 ? <div>مفيش مطابقات ظاهرة للطلب ده</div> : null}
          {request.matches.map((match) => <Comparison key={JSON.stringify([match.id, match.previous])} match={match} onOffer={onOffer} />)}
        </div>
      ) : null}
    </div>
  );
};

export const ContextView = ({ context, onSchedule, onChangeSale, onOffer, onToday }: OfferControl & { onToday?: () => void; context: BuyerContext; onSchedule: () => void; onChangeSale: (change: SaleChange) => void }) => {
  const { person, lastCall, requests, history, withSightings } = context;
  const linkedSeller = person.sellFirstLead;
  const { sellFirstLeadId, moneyReadiness } = person;
  const waiting = moneyReadiness === 'MUST_SELL_FIRST';
  const seller = SELLER_STAGES.find(([value]) => value === person.sellerStage)?.[1];
  const buyer = BUYER_STAGES.find(([value]) => value === person.buyerStage)?.[1];
  return (
    <div data-testid="buyer-context">
      <strong><bdi>{person.name.firstName} {person.name.lastName}</bdi>{buyer && ` · مشتري ${buyer}`}{seller && ` · بايع ${seller}`}</strong>
      {person.leadSource && <div>جه منين؟ {source[person.leadSource]}</div>}
      {lastCall && <div>آخر محاولة تواصل · {date(lastCall.calledAt)} · {channel[lastCall.channel]} {lastCall.outcome && `· ${callResult[lastCall.outcome]}`}</div>}
      {context.lastTakeover && <div>آخر استلام يدوي · {date(context.lastTakeover)}</div>}
      {lastCall?.callbackDueAt && <div>اتصال مطلوب · {date(lastCall.callbackDueAt)}</div>}
      {lastCall?.name && <div><bdi>{lastCall.name}</bdi></div>}
      {context.lastExchange && context.lastExchange.calledAt !== lastCall?.calledAt && (
        <div>آخر تواصل · {date(context.lastExchange.calledAt)} · {channel[context.lastExchange.channel]} · <bdi>{context.lastExchange.name}</bdi></div>
      )}
      {context.openQuestions.map((q) => <BuyerQuestion key={q.id} question={q} />)}
      {person.bookedAt && <div>ميعاد المكالمة أو التصوير · {date(person.bookedAt)}</div>}
      {context.viewing && <div>معاينة محجوزة · {date(context.viewing)}</div>}
      {person.followUpAt && <div>المتابعة الجاية · {date(person.followUpAt)}</div>}
      {onToday && !context.today && <button style={button} type="button" onClick={onToday}>العميل فين في اليوم؟</button>}
      {context.today && (
        <div style={section} data-testid="buyer-today">
          <strong>اليوم</strong>
          <div>شغل المساعد ← مكالمات النهارده · {context.callsReason ?? 'الصلاحيات مش كافية'}</div>
          <div>المعاينات الجاية · {context.viewing === undefined ? 'الصلاحيات مش كافية' : context.viewing ? date(context.viewing) : 'مفيش معاينة محجوزة أو متأكدة من النهارده'}</div>
          {context.today.decisions.map((item, index) => <div key={index}>{item.label} · {item.reason} {item.until && date(item.until)}</div>)}
          {context.today.restricted && <div>الصلاحيات مش كافية لمراجعة كل القرارات.</div>}
          {!context.today.decisions.length && !context.today.restricted && <div>مفيش قرار مستحق للعميل دلوقتي.</div>}
          <button style={button} type="button" onClick={onToday}>ارجع للعميل</button>
        </div>
      )}
      <div>الفلوس · {person.moneyReadiness === 'READY' ? 'جاهزة' : person.moneyReadiness === 'MUST_SELL_FIRST' ? 'لازم يبيع الأول' : 'مش معروفة'}</div>
      {(waiting || sellFirstLeadId) && (
        <div data-testid="buyer-sale">
          {!waiting && <strong>لسه فيه بيعة مرتبطة بالمشتري. راجع الرابط قبل ما تفصله.</strong>}
          {linkedSeller ? (
            <button style={button} type="button" onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'person', objectRecordId: linkedSeller.id })}>
              افتح بيانات البائع · <bdi>{linkedSeller.name.firstName} {linkedSeller.name.lastName}</bdi>
            </button>
          ) : person.sellFirstLeadId === null ? (
            <>
              <div>البائع مش معروف. اسأل المشتري عن اسمه في المتابعة الجاية.</div>
              {!person.followUpAt && context.canSchedule && <button style={button} type="button" onClick={onSchedule}>سجّل متابعة النهارده</button>}
            </>
          ) : <div>بيانات البائع مش متاحة</div>}
          {sellFirstLeadId && context.canClear && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBlock: 8 }}>
              <button style={button} type="button" onClick={() => onChangeSale({ sellerId: sellFirstLeadId, readiness: moneyReadiness, action: 'clear' })}>
                افصل البيعة بس
              </button>
              {waiting && context.canMarkReady && (
                <button style={button} type="button" onClick={() => onChangeSale({ sellerId: sellFirstLeadId, readiness: moneyReadiness, action: 'ready' })}>
                  الفلوس جاهزة · افصل البيعة
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {requests.length > 0 && <strong>بيدوّر على إيه؟</strong>}
      {!withSightings && requests.length > 0 && <div>صلاحياتك بتعرض عروض المكتب بس.</div>}
      {requests.map((request) => <RequestCard key={request.id} request={request} onOffer={context.canOffer ? onOffer : undefined} />)}
      {buyer && requests.length === 0 && <div>مفيش طلب شغال</div>}
      {history.length > 0 && (
        <div style={section} data-testid="buyer-offers">
          <strong>سجل العروض لكل الطلبات</strong>
          <div>تسجيل العرض مش تأكيد إن رسالة وصلت.</div>
          {history.map((entry) => (
            <div key={entry.id} style={section}>
              <bdi>{entry.listing ? entry.listing.name || 'عرض بدون اسم' : 'العرض مش متاح'}</bdi> · <strong>{response[entry.outcome]}</strong>
              <div>{date(entry.proposedAt)} {entry.createdBy?.name && <>· سجله <bdi>{entry.createdBy.name}</bdi></>}</div>
              {entry.note && <div><bdi>{entry.note}</bdi></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

type PanelRequest = { inspectToday?: boolean; offer?: OfferAction; scheduleSaleFollowUp?: boolean; saleChange?: SaleChange };

type PanelState = { request: PanelRequest; answer: ContextAnswer | null };

// The host can queue two clicks before the worker removes the button. Only the displayed state may start a request.
export const beginPanelRequest = (current: PanelState, displayed: PanelState, next: PanelRequest): PanelState =>
  current === displayed && current.answer ? { request: next, answer: null } : current;

export const Customer = ({ recordId, onBoard }: { recordId: string; onBoard?: () => void }) => {
  const [active, setActive] = useState(false);
  const [panel, setPanel] = useState<PanelState>({ request: {}, answer: null });
  const { request, answer } = panel;
  const pending = request.offer ? 'بسجّل العرض...' : request.saleChange ? 'بفصل البيعة...' : request.scheduleSaleFollowUp ? 'بسجّل المتابعة...' : 'بحمّل...';
  useEffect(() => {
    const reason = request.offer ? 'مقدرتش أتأكد من تسجيل العرض. اضغط تحديث وراجع السجل.' : request.saleChange ? 'مقدرتش أتأكد من فصل البيعة. اضغط تحديث.'
      : request.scheduleSaleFollowUp ? 'مقدرتش أتأكد من حفظ المتابعة. اضغط تحديث.' : 'مقدرتش أحمّل بيانات العميل والمطابقات';
    let cancelled = false;
    void callRoute<ContextAnswer>('/buyer-context', { recordId, ...request }).then(
      (result) => { if (!cancelled) setPanel({ request, answer: result }); },
      () => { if (!cancelled) setPanel({ request, answer: { ok: false, reason } }); },
    );
    return () => { cancelled = true; };
  }, [recordId, request]);
  const load = (next: PanelRequest) => {
    setPanel((current) => beginPanelRequest(current, panel, next));
  };

  return (
    <div dir="rtl" style={{ direction: 'rtl', padding: 12, fontSize: 14, lineHeight: 1.7, overflowWrap: 'anywhere' }}>
      {!active && onBoard && <button type="button" style={button} onClick={onBoard}>رجوع للوحة</button>}
      {answer?.ok && (active ? <CallPanel initial={answer.context} recordId={recordId}
        onBoard={onBoard} onClose={() => { setActive(false); load({}); }}
        compare={(match, onOffer) => <Comparison key={JSON.stringify([match.id, match.previous])} match={match} onOffer={onOffer} inCall />} />
        : <button style={button} type="button" data-testid="call-start" onClick={() => setActive(true)}>ابدأ مكالمة · <bdi>{answer.context.person.name.firstName} {answer.context.person.name.lastName}</bdi></button>)}
      {!active && <>
      {answer?.ok && <Nurture personId={recordId} />}
      {!onBoard && <ContactPermission key={recordId} recordId={recordId} />}
      {!onBoard && <BuyerPriority recordId={recordId} />}
      {answer?.ok && <div>البيانات وقت آخر تحديث. لو عدّلت بيانات العميل، اضغط تحديث.</div>}
      {answer?.ok && request.offer && <div role="status">العرض موجود في السجل. مفيش رسالة اتبعتت.</div>}
      {answer?.ok && request.saleChange && answer.context.person.sellFirstLeadId === null && (
        <div role="status">اتفصلت البيعة. لو الرابط لسه ظاهر فوق، افتح الصفحة من جديد.</div>
      )}
      {answer === null ? <div role="status">{pending}</div> : answer.ok ? (
        <ContextView
          context={answer.context}
          onOffer={(offer) => load({ offer })}
          onToday={() => {
            if (!answer.context.today) return load({ inspectToday: true });
            setPanel((current) => current === panel ? { request, answer: { ok: true, context: { ...answer.context, today: null } } } : current);
          }}
          onSchedule={() => load({ scheduleSaleFollowUp: true })}
          onChangeSale={(saleChange) => load({ saleChange })}
        />
      ) : <div role="alert">{answer.reason}</div>}
      {answer && <button style={button} type="button" onClick={() => load({})}>تحديث</button>}
      </>}
    </div>
  );
};

const BuyerPanel = () => {
  const [recordId] = useSelectedRecordIds();
  return recordId ? <Customer key={recordId} recordId={recordId} /> : null;
};

export default defineFrontComponent({
  universalIdentifier: BUYER_CONTEXT_FRONT_COMPONENT,
  name: 'buyer-context-front-component',
  description: 'طلبات المشتري والمطابقات وسجل العروض',
  component: BuyerPanel,
});
