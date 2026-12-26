import { useEffect, useState } from 'react';
import { Nurture } from 'src/front-components/nurture';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useSelectedRecordIds } from 'twenty-sdk/front-component';

import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { callRoute } from 'src/front-components/app-route';
import { BuyerPriority } from 'src/front-components/buyer-priority';
import { BuyerQuestion, CallPanel } from 'src/front-components/call-panel';
import { ContactPermission } from 'src/front-components/contact-permission';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { BUYER_CONTEXT_FRONT_COMPONENT } from 'src/ids';
import { type Amount } from 'src/jobs/match';
import { type BuyerContext, type ContextAnswer, type OfferAction, type SaleChange } from 'src/logic-functions/buyer-context.logic-function';

const section = { borderTop: '1px solid #94a3b866', paddingBlock: 10 } as const;
const button = { font: 'inherit', background: 'transparent', color: 'inherit', border: '1px solid #94a3b888', borderRadius: 6, cursor: 'pointer', padding: '2px 8px' };

type Request = BuyerContext['requests'][number];
type OfferControl = { onOffer?: (offer: OfferAction) => void };
const useBuyerDisplay = () => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const date = (value: string) => new Date(value).toLocaleString(locale, { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
  const money = (value: Amount) => typeof value === 'number' ? value.toLocaleString(locale) + t(' جنيه', ' EGP') : value === 'FOREIGN' ? t('عملة تانية', 'Different currency') : t('السعر مش معروف', 'Price unknown');
  const typeLabel = (key: string) => widgetLabel(PROPERTY_TYPES.find(([value]) => value === key)?.[1] ?? '', en);
  const response = { WAITING: t('اتعرض ومستني رد', 'Offered, awaiting reply'), INTERESTED: t('مهتم', 'Interested'), NOT_INTERESTED: t('مش مهتم', 'Not interested') };
  return { en, t, dir, date, money, typeLabel, response };
};

const Comparison = ({ match, onOffer, inCall }: { inCall?: boolean; match: Request['matches'][number] } & OfferControl) => {
  const { en, t, response, date, money, typeLabel } = useBuyerDisplay();
  const fit = { EXACT: t('مناسب للطلب', 'Matches the request'), OVER_BUDGET: t('فوق الميزانية', 'Over budget'), PRICE_UNKNOWN: t('السعر محتاج تأكيد', 'Price needs confirmation'), OTHER_CURRENCY: t('بعملة تانية', 'Different currency') };
  const [confirm, setConfirm] = useState(false);
  const { listingId, previous } = match;
  const eligible = listingId && match.live && match.fit && (previous || match.status === 'NEW');
  const external = match.kind === 'sighting';
  const origin = external ? (match.source === 'OTHER_OFFICE' ? t('مكتب تاني', 'Another office') : t('فرصة خارجية', 'External lead')) : t('عرض المكتب', 'Office listing');
  const price = match.conflictingDealType
    ? (match.conflictingDealType === 'RENT' ? t('العرض للإيجار والطلب شراء', 'Rental listing, purchase request') : t('العرض للبيع والطلب إيجار', 'Sale listing, rental request'))
    : money(match.total);
  const status = match.proposal ? response[match.proposal] : {
    NEW: t('لسه مقترح', 'Suggested'), OFFERED: t('اتعرض حسب المطابقة', 'Offered per match'), INTERESTED: t('مهتم حسب المطابقة', 'Interested per match'), NOT_INTERESTED: t('مش مهتم حسب المطابقة', 'Not interested per match'), DISMISSED: t('اتشال', 'Dismissed'),
  }[match.status];
  return (
    <div style={section} data-testid="buyer-comparison">
      <strong>{origin} · <bdi>{match.name || t('بدون اسم', 'Unnamed')}</bdi></strong>
      <div>{match.type ? typeLabel(match.type) : t('النوع مش معروف', 'Unknown type')} · <bdi>{match.area || t('المنطقة خارج الطلب أو مش معروفة', 'Area unknown or outside request')}</bdi> · {price}</div>
      <div>{external ? t('آخر ظهور', 'Last seen') : t('آخر تعديل', 'Last updated')} {date(match.date)}</div>
      <div>{t('المطابقة ·', 'Match ·')} {match.live ? (match.fit ? fit[match.fit] : t('مش مطابق دلوقتي', 'No longer matches')) : external ? t('ظهور قديم', 'Outdated sighting') : t('مش متاح', 'Unavailable')}</div>
      {match.reason && <div>{widgetLabel(match.reason, en)}</div>}
      <div>{t('العرض والرد ·', 'Offer and response ·')} <strong>{status}</strong>{!match.proposal && match.status === 'NEW' && t(' · مفيش عرض مسجّل', ' · No offer recorded')}</div>
      {previous && <div>{t('آخر عرض ·', 'Last offered ·')} {date(previous.proposedAt)}</div>}
      {onOffer && eligible && listingId && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBlock: 8 }}>
          {confirm ? (
            <>
              <span>{t('عرضت', 'Did you offer')} <bdi>{match.name}</bdi>{previous ? t(' تاني', ' again') : ''} {t('في محادثة فعلًا؟ التسجيل مش هيبعت رسالة.', 'in a conversation? Recording this will not send a message.')}</span>
              <button style={button} type="button" onClick={() => { setConfirm(false); onOffer({ matchId: match.id, listingId, previous }); }}>{t('أيوه، سجّل العرض', 'Yes, record offer')}</button>
              <button style={button} type="button" onClick={() => setConfirm(false)}>{t('إلغاء', 'Cancel')}</button>
            </>
          ) : (
            <button style={button} type="button" onClick={() => setConfirm(true)}>{previous ? t('سجّل عرض تاني', 'Record another offer') : t('اتعرض عليها', 'Record offer')}</button>
          )}
        </div>
      )}
      {external ? <div>{t('اتأكد من المصدر إن العقار متاح وراجع السعر وشروط الدفع قبل ما تعرضه.', 'Confirm availability, price and payment terms with the source before offering this property.')}</div> : null}
      {inCall ? <a href={'/object/match/' + match.id} target="_blank" rel="noopener noreferrer">{t('افتح المطابقة ↗', 'Open match ↗')}</a> :
      <button style={button} type="button" onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'match', objectRecordId: match.id })}>{t('افتح المطابقة', 'Open match')}</button>}
    </div>
  );
};

const RequestCard = ({ request, onOffer }: { request: Request } & OfferControl) => {
  const { t, money, typeLabel } = useBuyerDisplay();
  const payment = { CASH: t('كاش', 'Cash'), INSTALLMENTS: t('تقسيط', 'Installments'), EITHER: t('كاش أو تقسيط', 'Cash or installments') };
  const [open, setOpen] = useState(true);
  const budget = [
    request.budgetMin !== null && t('من ', 'From ') + money(request.budgetMin),
    request.budgetMax !== null && t('لحد ', 'Up to ') + money(request.budgetMax),
  ].filter(Boolean).join(' ');
  return (
    <div style={section} data-testid="buyer-request">
      <button style={button} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '−' : '+'} <bdi>{request.name || t('طلب شغال', 'Active request')}</bdi>
      </button>
      <div>{request.dealType === 'SALE' ? t('شراء', 'Buy') : t('إيجار', 'Rent')} · {request.propertyTypes.map(typeLabel).join(t(' أو ', ' or ')) || t('أي نوع', 'Any type')} · <bdi>{request.areas.join(t(' أو ', ' or ')) || t('المنطقة مش مسجلة', 'Area not recorded')}</bdi></div>
      <div>{budget || t('الميزانية مش مسجلة', 'Budget not recorded')} {request.dealType === 'RENT' ? t('شهريًا', 'per month') : payment[request.paymentMode]}</div>
      {open ? (
        <div>
          {request.notes ? <div><bdi>{request.notes}</bdi></div> : null}
          {request.matches.length === 0 ? <div>{t('مفيش مطابقات ظاهرة للطلب ده', 'No visible matches for this request')}</div> : null}
          {request.matches.map((match) => <Comparison key={JSON.stringify([match.id, match.previous])} match={match} onOffer={onOffer} />)}
        </div>
      ) : null}
    </div>
  );
};

export const ContextView = ({ context, onSchedule, onChangeSale, onOffer, onToday }: OfferControl & { onToday?: () => void; context: BuyerContext; onSchedule: () => void; onChangeSale: (change: SaleChange) => void }) => {
  const { en, t, dir, response, date } = useBuyerDisplay();
  const source: Record<string, string> = {
    AD: t('إعلان', 'Ad'), POST: t('بوست', 'Post'), GROUP: t('جروب', 'Group'), PAGE_DM: t('رسالة للصفحة', 'Page message'), DIRECT_OUTREACH: t('احنا كلمناه', 'Outbound contact'), REFERRAL: t('ترشيح', 'Referral'), SIGN: t('يافطة', 'Sign'), DAD: t('بابا', 'Dad'),
  };
  const channel: Record<string, string> = { VIVIA: t('فيفيا', 'Vivia'), PHONE: t('تليفون', 'Phone'), WHATSAPP: t('واتساب', 'WhatsApp'), MESSENGER: t('ماسنجر', 'Messenger'), IN_PERSON: t('مقابلة', 'In person') };
  const callResult: Record<string, string> = { SPOKE: t('اتكلمنا', 'Spoke'), NO_ANSWER: t('مردش', 'No answer'), CALL_BACK: t('نكلمه تاني', 'Call back'), BOOKED: t('حجز معاد', 'Appointment booked'), WRONG_NUMBER: t('رقم غلط', 'Wrong number'), ...response };
  const { person, lastCall, requests, history, withSightings } = context;
  const linkedSeller = person.sellFirstLead;
  const { sellFirstLeadId, moneyReadiness } = person;
  const waiting = moneyReadiness === 'MUST_SELL_FIRST';
  const seller = SELLER_STAGES.find(([value]) => value === person.sellerStage)?.[1];
  const buyer = BUYER_STAGES.find(([value]) => value === person.buyerStage)?.[1];
  return (
    <div dir={dir} style={{ direction: dir }} data-testid="buyer-context">
      <strong><bdi>{person.name.firstName} {person.name.lastName}</bdi>{buyer && t(' · مشتري ', ' · Buyer ') + widgetLabel(buyer, en)}{seller && t(' · بايع ', ' · Seller ') + widgetLabel(seller, en)}</strong>
      {person.leadSource && <div>{t('جه منين؟', 'Lead source')} {source[person.leadSource]}</div>}
      {lastCall && <div>{t('آخر محاولة تواصل ·', 'Last contact attempt ·')} {date(lastCall.calledAt)} · {channel[lastCall.channel]} {lastCall.outcome && `· ${callResult[lastCall.outcome]}`}</div>}
      {context.lastTakeover && <div>{t('آخر استلام يدوي ·', 'Last manual takeover ·')} {date(context.lastTakeover)}</div>}
      {lastCall?.callbackDueAt && <div>{t('اتصال مطلوب ·', 'Callback due ·')} {date(lastCall.callbackDueAt)}</div>}
      {lastCall?.name && <div><bdi>{lastCall.name}</bdi></div>}
      {context.lastExchange && context.lastExchange.calledAt !== lastCall?.calledAt && (
        <div>{t('آخر تواصل ·', 'Last contact ·')} {date(context.lastExchange.calledAt)} · {channel[context.lastExchange.channel]} · <bdi>{context.lastExchange.name}</bdi></div>
      )}
      {context.openQuestions.map((q) => <BuyerQuestion key={q.id} question={q} />)}
      {person.bookedAt && <div>{t('ميعاد المكالمة أو التصوير ·', 'Call or photo shoot ·')} {date(person.bookedAt)}</div>}
      {context.viewing && <div>{t('معاينة محجوزة ·', 'Viewing booked ·')} {date(context.viewing)}</div>}
      {person.followUpAt && <div>{t('المتابعة الجاية ·', 'Next follow-up ·')} {date(person.followUpAt)}</div>}
      {onToday && !context.today && <button style={button} type="button" onClick={onToday}>{t('العميل فين في اليوم؟', 'Show this customer in today’s schedule')}</button>}
      {context.today && (
        <div style={section} data-testid="buyer-today">
          <strong>{t('اليوم', 'Today')}</strong>
          <div>{t('شغل المساعد ← مكالمات النهارده ·', 'Assistant tasks → Today’s calls ·')} {context.callsReason ? widgetLabel(context.callsReason, en) : t('الصلاحيات مش كافية', 'Insufficient permissions')}</div>
          <div>{t('المعاينات الجاية ·', 'Upcoming viewings ·')} {context.viewing === undefined ? t('الصلاحيات مش كافية', 'Insufficient permissions') : context.viewing ? date(context.viewing) : t('مفيش معاينة محجوزة أو متأكدة من النهارده', 'No booked or confirmed viewings from today onward')}</div>
          {context.today.decisions.map((item, index) => <div key={index}>{widgetLabel(item.label, en)} · {widgetLabel(item.reason, en)} {item.until && date(item.until)}</div>)}
          {context.today.restricted && <div>{t('الصلاحيات مش كافية لمراجعة كل القرارات.', 'You do not have permission to review all decisions.')}</div>}
          {!context.today.decisions.length && !context.today.restricted && <div>{t('مفيش قرار مستحق للعميل دلوقتي.', 'No decisions due for this customer.')}</div>}
          <button style={button} type="button" onClick={onToday}>{t('ارجع للعميل', 'Back to customer')}</button>
        </div>
      )}
      <div>{t('الفلوس ·', 'Funds ·')} {person.moneyReadiness === 'READY' ? t('جاهزة', 'Ready') : person.moneyReadiness === 'MUST_SELL_FIRST' ? t('لازم يبيع الأول', 'Must sell first') : t('مش معروفة', 'Unknown')}</div>
      {(waiting || sellFirstLeadId) && (
        <div data-testid="buyer-sale">
          {!waiting && <strong>{t('لسه فيه بيعة مرتبطة بالمشتري. راجع الرابط قبل ما تفصله.', 'A sale is still linked to this buyer. Check the link before removing it.')}</strong>}
          {linkedSeller ? (
            <button style={button} type="button" onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'person', objectRecordId: linkedSeller.id })}>
              {t('افتح بيانات البائع ·', 'Open seller record ·')} <bdi>{linkedSeller.name.firstName} {linkedSeller.name.lastName}</bdi>
            </button>
          ) : person.sellFirstLeadId === null ? (
            <>
              <div>{t('البائع مش معروف. اسأل المشتري عن اسمه في المتابعة الجاية.', 'Seller unknown. Ask the buyer for the seller’s name at the next follow-up.')}</div>
              {!person.followUpAt && context.canSchedule && <button style={button} type="button" onClick={onSchedule}>{t('سجّل متابعة النهارده', 'Schedule a follow-up today')}</button>}
            </>
          ) : <div>{t('بيانات البائع مش متاحة', 'Seller details unavailable')}</div>}
          {sellFirstLeadId && context.canClear && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBlock: 8 }}>
              <button style={button} type="button" onClick={() => onChangeSale({ sellerId: sellFirstLeadId, readiness: moneyReadiness, action: 'clear' })}>
                {t('افصل البيعة بس', 'Unlink sale only')}
              </button>
              {waiting && context.canMarkReady && (
                <button style={button} type="button" onClick={() => onChangeSale({ sellerId: sellFirstLeadId, readiness: moneyReadiness, action: 'ready' })}>
                  {t('الفلوس جاهزة · افصل البيعة', 'Mark funds ready and unlink sale')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {requests.length > 0 && <strong>{t('بيدوّر على إيه؟', 'What is the buyer looking for?')}</strong>}
      {!withSightings && requests.length > 0 && <div>{t('صلاحياتك بتعرض عروض المكتب بس.', 'You can only see office listings.')}</div>}
      {requests.map((request) => <RequestCard key={request.id} request={request} onOffer={context.canOffer ? onOffer : undefined} />)}
      {buyer && requests.length === 0 && <div>{t('مفيش طلب شغال', 'No active request')}</div>}
      {history.length > 0 && (
        <div style={section} data-testid="buyer-offers">
          <strong>{t('سجل العروض لكل الطلبات', 'Offer history for all requests')}</strong>
          <div>{t('تسجيل العرض مش تأكيد إن رسالة وصلت.', 'Recording an offer does not confirm message delivery.')}</div>
          {history.map((entry) => (
            <div key={entry.id} style={section}>
              <bdi>{entry.listing ? entry.listing.name || t('عرض بدون اسم', 'Unnamed listing') : t('العرض مش متاح', 'Listing unavailable')}</bdi> · <strong>{response[entry.outcome]}</strong>
              <div>{date(entry.proposedAt)} {entry.createdBy?.name && <>{t('· سجله', '· Recorded by')} <bdi>{entry.createdBy.name}</bdi></>}</div>
              {entry.note && <div><bdi>{entry.note}</bdi></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

type PanelRequest = { startCall?: true; inspectToday?: boolean; offer?: OfferAction; scheduleSaleFollowUp?: boolean; saleChange?: SaleChange };

type PanelState = { request: PanelRequest; answer: ContextAnswer | null };

// The host can queue two clicks before the worker removes the button. Only the displayed state may start a request.
export const beginPanelRequest = (current: PanelState, displayed: PanelState, next: PanelRequest): PanelState =>
  current === displayed && current.answer ? { request: next, answer: null } : current;

export const Customer = ({ recordId, onBoard }: { recordId: string; onBoard?: () => void }) => {
  const { en, t, dir } = useOfficeLanguage();
  const [panel, setPanel] = useState<PanelState>({ request: {}, answer: null });
  const { request, answer } = panel;
  const active = request.startCall && answer?.ok;
  const pending = request.offer ? t('بسجّل العرض...', 'Recording offer…') : request.saleChange ? t('بفصل البيعة...', 'Unlinking sale…') : request.scheduleSaleFollowUp ? t('بسجّل المتابعة...', 'Saving follow-up…') : t('بحمّل...', 'Loading…');
  useEffect(() => {
    const reason = request.offer ? t('مقدرتش أتأكد من تسجيل العرض. اضغط تحديث وراجع السجل.', 'Could not confirm the offer was recorded. Refresh and check the history.') : request.saleChange ? t('مقدرتش أتأكد من فصل البيعة. اضغط تحديث.', 'Could not confirm the sale was unlinked. Refresh to check.')
      : request.scheduleSaleFollowUp ? t('مقدرتش أتأكد من حفظ المتابعة. اضغط تحديث.', 'Could not confirm the follow-up was saved. Refresh to check.') : t('مقدرتش أحمّل بيانات العميل والمطابقات', 'Could not load customer details and matches');
    let cancelled = false;
    void callRoute<ContextAnswer>('/buyer-context', request.startCall ? { recordId } : { recordId, ...request }).then(
      (result) => { if (!cancelled) setPanel({ request, answer: result }); },
      () => { if (!cancelled) setPanel({ request, answer: { ok: false, reason } }); },
    );
    return () => { cancelled = true; };
  }, [recordId, request]);
  const load = (next: PanelRequest) => {
    setPanel((current) => beginPanelRequest(current, panel, next));
  };

  return (
    <div dir={dir} style={{ direction: dir, padding: 12, fontSize: 14, lineHeight: 1.7, overflowWrap: 'anywhere' }}>
      {!active && onBoard && <button type="button" style={button} onClick={onBoard}>{t('رجوع للوحة', 'Back to board')}</button>}
      {answer?.ok && (active ? <CallPanel initial={answer.context} recordId={recordId}
        onBoard={onBoard} onClose={() => load({})}
        compare={(match, onOffer) => <Comparison key={JSON.stringify([match.id, match.previous])} match={match} onOffer={onOffer} inCall />} />
        : <button style={button} type="button" data-testid="call-start" onClick={() => load({ startCall: true })}>{t('ابدأ مكالمة ·', 'Start call ·')} <bdi>{answer.context.person.name.firstName} {answer.context.person.name.lastName}</bdi></button>)}
      {!active && <>
      {answer?.ok && <Nurture personId={recordId} />}
      {!onBoard && <ContactPermission key={recordId} recordId={recordId} />}
      {!onBoard && <BuyerPriority recordId={recordId} />}
      {answer?.ok && <div>{t('البيانات وقت آخر تحديث. لو عدّلت بيانات العميل، اضغط تحديث.', 'Details reflect the last refresh. Refresh after editing the customer.')}</div>}
      {answer?.ok && request.offer && <div role="status">{t('العرض موجود في السجل. مفيش رسالة اتبعتت.', 'Offer recorded. No message sent.')}</div>}
      {answer?.ok && request.saleChange && answer.context.person.sellFirstLeadId === null && (
        <div role="status">{t('اتفصلت البيعة. لو الرابط لسه ظاهر فوق، افتح الصفحة من جديد.', 'Sale unlinked. Reopen the page if the link still appears above.')}</div>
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
      ) : <div role="alert">{widgetLabel(answer.reason, en)}</div>}
      {answer && <button style={button} type="button" onClick={() => load({})}>{t('تحديث', 'Refresh')}</button>}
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
