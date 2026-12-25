import { type ReactNode, useRef, useState } from 'react';

import { blankIntent, cheaper, results, suitable, type Command, type Intent, type Option } from 'src/decisions/call-session';
import { callRoute } from 'src/front-components/app-route';
import { Load as Price } from 'src/front-components/price-sources.front-component';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { amount } from 'src/jobs/api';
import { type BuyerContext, type ContextAnswer, type OfferAction } from 'src/logic-functions/buyer-context.logic-function';

const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBlock: 6 } as const;
const box = { padding: 10, border: '1px solid #94a3b877', borderRadius: 8, marginBlock: 8, minWidth: 0 };
const button = { font: 'inherit', padding: '5px 10px', color: 'inherit', background: 'transparent', border: '1px solid #94a3b899', borderRadius: 6, cursor: 'pointer', overflowWrap: 'anywhere' } as const;
const primary = { ...button, color: 'white', background: '#106057' };
const date = (value: string) => new Date(value).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
const money = (value: unknown) => typeof value === 'number' ? value.toLocaleString('en-US') + ' جنيه' : 'غير محدد';

const handoff = {
  ar: {
    waiting: 'سؤال مستني رد', listing: 'عرض المكتب', details: 'العقار ومصدر العرض والمعاينات', property: 'العقار', offices: 'المكاتب',
    sourcedBy: 'اللي جاب العرض للمكتب', owner: 'المالك', unknown: 'مش معروف', sighting: 'ظهور في جروب',
    poster: 'اللي نزّل البوست', seenAt: 'اتشاف', recordedAt: 'اتسجّل', recordedBy: 'اللي سجّله',
    original: 'البوست الأصلي', profile: 'صفحة الناشر', postedAt: 'اتنشر', link: 'رابط البوست',
    viewing: 'المعاينة', scheduled: 'الميعاد', BOOKED: 'محجوزة · الحضور مش مسجّل', CONFIRMED: 'متأكدة · الحضور مش مسجّل',
    DONE: 'الحالة المسجّلة · اتعملت', NO_SHOW: 'ماجاش', CANCELLED: 'اتلغت',
  },
  en: {
    waiting: 'Unanswered question', listing: 'Office listing', details: 'Property, source and viewings', property: 'Property', offices: 'Offices',
    sourcedBy: 'Introduced to the office by', owner: 'Owner', unknown: 'Unknown', sighting: 'Group sighting',
    poster: 'Posted by', seenAt: 'Seen', recordedAt: 'Recorded', recordedBy: 'Recorded by',
    original: 'Original post', profile: 'Author profile', postedAt: 'Published', link: 'Post link',
    viewing: 'Viewing', scheduled: 'Scheduled for', BOOKED: 'Booked · Attendance unrecorded', CONFIRMED: 'Confirmed · Attendance unrecorded',
    DONE: 'Recorded status · Held', NO_SHOW: 'No show', CANCELLED: 'Cancelled',
  },
};
const labels = handoff.ar;

const Link = ({ href, children }: { href: string; children: ReactNode }) =>
  <a href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>;
const when = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? date(value) : labels.unknown;
type Question = BuyerContext['openQuestions'][number];

const ViewingLink = ({ visit }: { visit: Question['visits'][number] }) => {
  const { BOOKED, CONFIRMED, DONE, NO_SHOW, CANCELLED } = labels;
  const status: Record<string, string> = { BOOKED, CONFIRMED, DONE, NO_SHOW, CANCELLED };
  return <div>
    <Link href={'/object/viewing/' + visit.id}>{labels.viewing}</Link> · {labels.scheduled} <bdi>{when(visit.startsAt)}</bdi> · {status[visit.status] || labels.unknown}
  </div>;
};

export const BuyerQuestion = ({ question: q }: { question: Question }) => (
  <div style={{ overflowWrap: 'anywhere', marginBlock: 6 }} data-testid={'buyer-question-' + q.id}>
    <strong>{labels.waiting}</strong> · <bdi>{q.question}</bdi>{q.askedAt && <> · <bdi>{when(q.askedAt)}</bdi></>}
    <div><Link href={'/object/listing/' + q.listingId}>{labels.listing} · <bdi>{q.listingName || labels.unknown}</bdi></Link></div>
    <details>
      <summary style={{ cursor: 'pointer', paddingBlock: 5 }}>{labels.details}</summary>
      <div>{q.propertyId
        ? <Link href={'/object/property/' + q.propertyId}>{labels.property} · <bdi>{q.propertyName || labels.unknown}</bdi></Link>
        : <>{labels.property} · {labels.unknown}</>}</div>
      <div>{labels.sourcedBy} · <bdi>{q.sourcedBy || labels.unknown}</bdi> · {labels.owner} · <bdi>{q.owner || labels.unknown}</bdi></div>
      {q.canReadOffices && <Link href="/objects/companies">{labels.offices}</Link>}
      {!q.sightings.length && <div>{labels.original} · {labels.unknown}</div>}
      {q.sightings.map((source) => <div key={source.id} style={box}>
        <Link href={'/object/sighting/' + source.id}>{labels.sighting}</Link> · {labels.seenAt} <bdi>{when(source.seenAt)}</bdi>
        <div>{labels.poster} · <bdi>{source.poster || labels.unknown}</bdi></div>
        <div>{labels.recordedBy} · <bdi>{source.recordedBy || labels.unknown}</bdi> · {labels.recordedAt} <bdi>{when(source.recordedAt)}</bdi></div>
        {source.url ? <Link href={source.url}>{labels.link}</Link> : <div>{labels.link} · {labels.unknown}</div>}
        {!source.posts.length && <div>{labels.original} · {labels.unknown} · {labels.postedAt} · {labels.unknown}</div>}
        {source.posts.map((post) => <div key={post.id}>
          <Link href={'/object/groupPost/' + post.id}>{labels.original}</Link> · {labels.postedAt} <bdi>{when(post.postedAt)}</bdi> ·{' '}
          {post.author ? <Link href={post.author}>{labels.profile}</Link> : <>{labels.profile} · {labels.unknown}</>}
        </div>)}
      </div>)}
      {q.visits.map((visit) => <ViewingLink key={visit.id} visit={visit} />)}
    </details>
  </div>
);

const blankTour = { time: '', realtorId: '', partnerId: '', agreement: '', payer: '', scope: '' };
type Props = {
  initial: BuyerContext; recordId: string; onClose: () => void; onBoard?: () => void;
  compare: (match: Option, onOffer?: (offer: OfferAction) => void) => ReactNode;
};
export const CallPanel = ({ initial, recordId, onClose, onBoard, compare }: Props) => {
  const [context, setContext] = useState(initial);
  const [started] = useState(() => new Date().toISOString());
  const [wishId, choose] = useState(initial.requests[0]?.id ?? '');
  const [drafts, setDrafts] = useState<Record<string, Intent>>({});
  const [side, setSide] = useState(false);
  const [price, setPrice] = useState(false);
  const [manual, setManual] = useState(false);
  const [outcome, setOutcome] = useState<keyof typeof results>();
  const [log, setLog] = useState({ objection: '', next: '', callback: '' });
  const [tours, setTours] = useState<Record<string, typeof blankTour>>({});
  const tourForm = tours[wishId] ?? blankTour;
  const form = { ...log, ...tourForm };
  const setTour = (patch: Partial<typeof blankTour>) => setTours((all) => ({ ...all, [wishId]: { ...(all[wishId] ?? blankTour), ...patch } }));
  const [saved, setSaved] = useState(false);
  const [booked, setBooked] = useState(false);
  const [discard, setDiscard] = useState<'board' | 'customer'>();
  const close = (target: 'board' | 'customer') => target === 'board' ? onBoard?.() : onClose();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const { person, team, requests, lastExchange, history } = context;
  const wish = requests.find((w) => w.id === wishId);
  const intent = drafts[wishId] ?? blankIntent(wishId);
  const current = wish?.matches.find((m) => m.listingId === intent.listingId);
  const alternatives = wish && current ? cheaper(wish, current) : [];
  const update = (change: Partial<Intent>) => setDrafts((all) => ({
    ...all, [wishId]: { ...(all[wishId] ?? blankIntent(wishId)), ...change },
  }));
  const submit = async (request: { command?: Command; offer?: OfferAction }) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const answer = await callRoute<ContextAnswer>('/buyer-context', { recordId, ...request });
      if (!answer.ok) return setError(answer.reason);
      setContext(answer.context);
      const action = request.command?.action;
      if (action === 'log') setSaved(true);
      if (action === 'book') setBooked(true);
      setMessage(action ? { log: 'اتسجلت المكالمة', book: 'اتحجزت الجولة في المعاينات', move: 'اتغيّر ميعاد الجولة', cancel: 'اتلغت الجولة' }[action]
        : request.offer ? 'العرض موجود في السجل. مفيش رسالة اتبعتت.' : 'اتحدّثت البيانات');
    } catch {
      setError('مقدرتش أتأكد من النتيجة. حدّث وراجع السجل قبل ما تعيد المحاولة.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const input = (id: string, label: string, key: keyof typeof form | 'note', time = false) => {
    const change = (event: unknown) => {
      const value = readSerializedValue(event) ?? '';
      if (key === 'note') update({ note: value });
      else if (key in blankTour) setTour({ [key]: value });
      else setLog((before) => ({ ...before, [key]: value }));
    };
    return <label style={{ display: 'block', marginBlock: 6 }}>{label}
      <input type={time ? 'datetime-local' : 'text'} dir={time ? 'ltr' : 'auto'} style={{ ...button, width: '100%', boxSizing: 'border-box', cursor: 'text' }}
        maxLength={3000} data-testid={id} value={key === 'note' ? intent.note : form[key]} onInput={change} onChange={change}
        disabled={busy || (saved && ['note', 'objection', 'next', 'callback'].includes(key))} />
    </label>;
  };
  const agents = (key: 'realtorId' | 'partnerId', test: string) => <div style={row}>
    {key === 'realtorId' ? 'المسؤول' : 'المشارك'}
    {team?.agents.map((agent) => <button key={agent.id} type="button" style={agent.id === form[key] ? primary : button}
      aria-pressed={agent.id === form[key]} data-testid={test + agent.id} disabled={busy || agent.id === form[key === 'realtorId' ? 'partnerId' : 'realtorId']}
      onClick={() => setTour({ [key]: agent.id })}>{agent.id === form[key] && '✓ '}<bdi>{agent.name}</bdi></button>)}
  </div>;
  const stops = intent.stops.map((id) => wish?.matches.find((match) => match.listingId === id));
  const stop = (option: Option) => {
    const id = option.listingId;
    if (!id || !option.propertyId || !suitable(option)) return null;
    const propertyId = option.propertyId;
    const picked = intent.stops.includes(id);
    return <button type="button" style={picked ? primary : button} disabled={busy || booked} data-testid={'call-stop-' + id} aria-pressed={picked}
      onClick={() => update({ properties: { ...intent.properties, [id]: propertyId }, stops: picked ? intent.stops.filter((item) => item !== id) : [...intent.stops, id] })}>
      {picked ? 'شيل من الجولة' : 'ضيف للجولة'} · <bdi>{option.name}</bdi></button>;
  };
  const invalid = Object.values(drafts).filter((draft) => {
    if (!draft.wishId) return false;
    const request = requests.find((w) => w.id === draft.wishId);
    return !request || (draft.listingId && !request.matches.some((m) => m.listingId === draft.listingId))
      || draft.stops.some((id) => !request.matches.some((m) => m.listingId === id && m.propertyId === draft.properties?.[id] && suitable(m)));
  });
  const detach = (draft: Intent) => {
    const stillOpen = requests.some((w) => w.id === draft.wishId);
    setDrafts((all) => {
      const next = { ...all };
      if (stillOpen) next[draft.wishId] = { ...blankIntent(draft.wishId), note: draft.note };
      else {
        delete next[draft.wishId];
        next[''] = { ...blankIntent(''), note: [all['']?.note, draft.note].filter(Boolean).join(' · ') };
      }
      return next;
    });
    choose(stillOpen ? draft.wishId : '');
    setPrice(false);
  };
  const compareOption = (m: Option) => compare(m, context.canOffer && !busy ? (offer) => void submit({ offer }) : undefined);
  return <div data-testid="call-panel" dir="rtl" style={{ direction: 'rtl', minWidth: 0, overflowWrap: 'anywhere' }}>
    <div style={{ ...box, background: '#edf8f7', color: '#124942' }} data-testid="call-header">
      <strong><bdi>{person.name.firstName} {person.name.lastName}</bdi> · {date(started)}</strong>
      <div>أول تواصل مسجّل · {context.firstContact ? date(context.firstContact) : 'مش معروف'} · آخر تواصل · {lastExchange ? <bdi>{date(lastExchange.calledAt)} · {lastExchange.name}</bdi> : 'مش مسجّل'}</div>
      <div>آخر محادثة فيفيا · {context.lastVivia ? <bdi>{date(context.lastVivia.calledAt)} · {context.lastVivia.name}</bdi> : 'مش مسجّلة'}</div>
      {context.lastTakeover && <div>آخر استلام يدوي · {date(context.lastTakeover)}</div>}
      <div>{manual ? 'المتابعة يدوية' : <button type="button" style={button} disabled={saved || busy} data-testid="call-takeover" onClick={() => setManual(true)}>هكمّل بنفسي</button>} · ده مش إيقاف للرد الآلي</div>
      {context.openQuestions.map((q) => <BuyerQuestion key={q.id} question={q} />)}
      {person.bookedAt && <div>مكالمة أو تصوير · {date(person.bookedAt)}</div>}
      {context.viewing && <div>معاينة · {date(context.viewing)}</div>}
      {person.followUpAt && <div>متابعة · {date(person.followUpAt)}</div>}
      <div>العروض السابقة · {history.length} {history.slice(0, 3).map((h) => <bdi key={h.id}> · {h.listing?.name} ({h.outcome === 'WAITING' ? 'مستني رد' : h.outcome === 'INTERESTED' ? 'مهتم' : 'مش مهتم'})</bdi>)}</div>
      <div>الفلوس · {person.moneyReadiness === 'MUST_SELL_FIRST' ? 'لازم يبيع الأول' : person.moneyReadiness === 'READY' ? 'جاهزة' : 'مش معروفة'}{' '}
        {person.sellFirstLead && <a href={'/object/person/' + person.sellFirstLead.id} target="_blank" rel="noopener noreferrer">افتح بيانات البائع · <bdi>{person.sellFirstLead.name.firstName} {person.sellFirstLead.name.lastName}</bdi> ↗</a>}</div>
      <div style={row}>{requests.map((w) => <button key={w.id} type="button" style={wishId === w.id ? primary : button}
        aria-pressed={wishId === w.id} data-testid={'call-request-' + w.id} disabled={busy}
        onClick={() => { choose(w.id); setPrice(false); }}>{wishId === w.id && '✓ '}<bdi>{w.name || w.areas.join(' · ') || 'طلب'}</bdi></button>)}</div>
      {drafts[''] && <button type="button" style={button} onClick={() => choose('')}>ملاحظة عامة للمكالمة</button>}
      {invalid.map((draft) => <div role="alert" key={draft.wishId}>
        الطلب أو العقار اتغيّر. <bdi>{draft.note}</bdi>
        <button type="button" style={button} disabled={busy} onClick={() => detach(draft)}>احتفظ بالملاحظة من غير ربطها بالعروض</button>
      </div>)}
      {wish && <div><bdi>{wish.areas.join(' أو ')}</bdi> · من {money(wish.budgetMin)} لحد {money(wish.budgetMax)} · {wish.paymentMode === 'CASH' ? 'كاش' : wish.paymentMode === 'INSTALLMENTS' ? 'تقسيط' : 'كاش أو تقسيط'}</div>}
      {input('call-note', saved ? 'الملاحظة المسجّلة' : 'ملاحظة المكالمة للطلب ده · لسه متحفظتش', 'note')}
      {input('call-next', 'الخطوة الجاية', 'next')}
    </div>
    <div style={row}>
      <button type="button" style={button} disabled={busy} onClick={() => void submit({})}>تحديث</button>
      <button type="button" style={button} disabled={busy} onClick={() => saved ? onClose() : setDiscard('customer')}>رجوع للعميل</button>
      {onBoard && <button type="button" style={button} disabled={busy} onClick={() => saved ? onBoard() : setDiscard('board')}>رجوع للوحة</button>}
      {discard && <><button type="button" style={button} disabled={busy} onClick={() => close(discard)}>خروج من غير حفظ الملاحظات</button>
        <button type="button" style={button} onClick={() => setDiscard(undefined)}>كمّل المكالمة</button></>}
    </div>
    {busy && <div role="status">براجع السجل…</div>}
    {error && <div role="alert">{error}</div>}
    {message && <div role="status">{message}</div>}
    <div style={row}>{wish?.matches.map((m) => m.listingId && <button key={m.id} type="button" data-testid={'call-listing-' + m.listingId}
      style={current?.id === m.id ? primary : button} disabled={busy} onClick={() => { update({ listingId: m.listingId ?? '' }); setPrice(false); }}>
      {current?.id === m.id && '✓ '}<bdi>{m.name}</bdi> · {money(m.total)}</button>)}</div>
    {current?.listingId && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flexDirection: side ? 'row' : 'column' }}>
      <div style={{ flex: side ? '1 1 260px' : undefined, minWidth: 0 }}>
        {compareOption(current)}
        <div style={row}>{stop(current)}
          <button type="button" style={button} data-testid="call-price" aria-expanded={price} onClick={() => setPrice(!price)}>{price ? 'اقفل السعر' : 'ليه السعر ده؟'}</button>
          <button type="button" style={button} data-testid="call-layout" aria-pressed={side} onClick={() => setSide(!side)}>{side ? 'البدائل تحت العرض' : 'البدائل جنب العرض'}</button>
        </div>
        {price && <Price key={current.listingId} id={current.listingId} />}
      </div>
      <div data-testid={side ? 'call-side' : 'call-inline'} style={{ ...box, flex: side ? '1 1 230px' : undefined, maxHeight: side ? '52vh' : undefined, overflowY: side ? 'auto' : undefined }}>
        <strong>بدائل أرخص من مطابقات المكتب المتاحة</strong>
        {!alternatives.length && <div>مفيش بديل أرخص مطابق بالسعر المعروف في الطلب ده.</div>}
        {alternatives.map((m) => <div key={m.id}>{compareOption(m)}
          <div>أرخص بـ {money(Number(current.total) - Number(m.total))}</div>{stop(m)}</div>)}
      </div>
    </div>}
    {context.canLog && <div style={box}>
      <strong>نتيجة المكالمة</strong>
      <div style={row}>{(['SPOKE', 'NO_ANSWER', 'CALL_BACK'] as const).map((key) =>
        <button type="button" key={key} data-testid={'call-outcome-' + key} style={key === outcome ? primary : button}
          disabled={busy || saved || (key === 'CALL_BACK' && !context.canSetFollowUp)} aria-pressed={outcome === key} onClick={() => setOutcome(key)}>{outcome === key && '✓ '}{results[key]}</button>)}</div>
      {outcome === 'CALL_BACK' && input('call-callback', 'ميعاد الاتصال بتوقيت القاهرة · هيبقى المتابعة الجاية بدل الميعاد القديم', 'callback', true)}
      {input('call-objection', 'اعتراض لو فيه', 'objection')}
      <button type="button" style={primary} data-testid="call-save" disabled={saved || busy || invalid.length > 0 || !outcome || (outcome === 'CALL_BACK' && !form.callback)}
        onClick={() => outcome && void submit({ command: { action: 'log', token: initial.token, calledAt: started, outcome, intents: Object.values(drafts),
          objection: form.objection, next: form.next, callback: form.callback, priorFollowUp: initial.person.followUpAt, manualTakeover: manual } })}>{saved ? 'اتسجلت المكالمة' : 'سجّل المكالمة'}</button>
    </div>}
    {team && <div style={box}>
      <strong>جولة معاينة · الحجز مش تأكيد ولا تحصيل</strong>
      {team.editable && input('viewing-time', 'ميعاد جديد بتوقيت القاهرة', 'time', true)}
      {team.tours.map((tour) => <div style={box} key={tour.id} data-testid={'viewing-route-' + tour.id}>
        <bdi>{tour.name}</bdi>
        <ViewingLink visit={tour} />
        <div style={{ whiteSpace: 'pre-wrap' }}><bdi>{tour.notes}</bdi></div>
        <div>المدفوع · {tour.viewingFee?.amountMicros == null ? 'مفيش دفع مسجّل' : money(amount(tour.viewingFee))}</div>
        {team.editable && tour.slotKey && ['BOOKED', 'CONFIRMED'].includes(tour.status) && <div style={row}>
          <button type="button" style={button} disabled={busy || !form.time} data-testid="viewing-change" onClick={() => void submit({ command: { action: 'move', id: tour.id, slotKey: tour.slotKey!, revision: tour.tourRevision, propertyId: tour.propertyId, listingId: tour.listingId, status: tour.status, time: form.time } })}>غيّر الميعاد</button>
          <button type="button" style={button} disabled={busy} data-testid="viewing-cancel" onClick={() => void submit({ command: { action: 'cancel', id: tour.id, slotKey: tour.slotKey!, revision: tour.tourRevision, propertyId: tour.propertyId, listingId: tour.listingId, status: tour.status, time: '' } })}>إلغاء الجولة</button>
        </div>}
      </div>)}
      {team.editable && !booked && stops.length > 0 && <>
        <div>بالترتيب · {stops.map((m, i) => <bdi key={i}>{i + 1}. {m?.name || 'عرض مش متاح'} </bdi>)}</div>
        {agents('realtorId', 'viewing-agent-')}{agents('partnerId', 'viewing-partner-')}
        {team.agents.length < 2 && <div>افتح <a href="/objects/people" target="_blank" rel="noopener noreferrer">الناس ↗</a> واختار لكل واحد من الاتنين «سمسار؟» ← «وسيط معانا» وبعدها اضغط تحديث.</div>}
        {input('viewing-agreement', 'رسوم متفق عليها بالجنيه لو فيه', 'agreement')}
        {input('viewing-scope', 'الرسوم بتغطي إيه؟', 'scope')}
        {input('viewing-payer', 'مين هيدفع؟', 'payer')}
        <div>جولة واحدة للفريق في الميعاد. الاتنين يقدروا يراجعوها من المعاينات. مفيش رسالة هتتبعت.</div>
        <button type="button" style={primary} data-testid="viewing-book" disabled={busy || invalid.includes(intent) || !form.time || !form.realtorId || !form.partnerId || stops.some((m) => !m || !suitable(m))}
          onClick={() => void submit({ command: { ...tourForm, action: 'book', token: initial.token, intent } })}>احجز الجولة · <bdi>{person.name.firstName} {person.name.lastName} ← {stops[0]?.name}</bdi></button>
      </>}
    </div>}
  </div>;
};
