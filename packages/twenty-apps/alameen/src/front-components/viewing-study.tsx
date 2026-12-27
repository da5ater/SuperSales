import { useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type Arm, type Comparison, type Enrollment, type StudyReply, type Totals } from 'src/scripts/comparison';
import { type Draft } from 'src/scripts/draft';

const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBlock: 8 } as const;
const arms = ['free', 'paid'] as const;
const initial = { arm: '' as Arm | '', eligible: false, qualified: false, offered: false, declined: false, collected: false, viewingId: '', travel: '', time: '' };
const labels: Record<keyof Totals, [string, string]> = {
  eligible: ['مشتري مؤهل للتجربة', 'Eligible buyers'],
  exposed: ['سمعوا النص', 'Heard the script'],
  qualified: ['محادثات مؤهلة', 'Qualified conversations'],
  offered: ['اتعرضت عليهم المعاينة', 'Offered a viewing'],
  declined: ['رفضوا قبل الحجز', 'Declined before booking'],
  booked: ['حجزوا', 'Booked'],
  attended: ['حضروا', 'Attended'],
  noShows: ['ماجوش', 'No-shows'],
  sales: ['مبيعات مقفولة دلوقتي', 'Currently closed sales'],
  commission: ['إجمالي العمولة المحصلة', 'Gross collected commission'],
  fees: ['رسوم محصّلة بالمحاكاة', 'Simulated fees collected'],
  travel: ['تكلفة الانتقال', 'Travel cost'],
  time: ['تكلفة الوقت', 'Time cost'],
};
const amounts = ['commission', 'fees', 'travel', 'time'];
const armLabels: Record<Arm, [string, string]> = { free: ['مجانًا', 'Free'], paid: ['١٬٠٠٠ جنيه', 'EGP 1,000'] };
const outcomes: Record<string, [string, string]> = {
  DONE: ['حضر', 'Attended'], NO_SHOW: ['ماجاش', 'No-show'], CANCELLED: ['اتلغت', 'Cancelled'],
  BOOKED: ['محجوزة', 'Booked'], CONFIRMED: ['متأكدة', 'Confirmed'],
};

const Results = ({ report }: { report: Comparison }) => {
  const { t } = useOfficeLanguage();
  const { gaps } = report;
  return <div>
    <strong data-testid="study-warning" role="status">
      {t('النتيجة غير حاسمة. صغر العينة وتحيّز الاختيار ممكن يغيّروا المقارنة.', 'Inconclusive. Small samples and selection bias can distort the comparison.')}
    </strong>
    <p>{t('اختيار المشترين يدوي. اللي رفضوا قبل الحجز بيفضلوا في المقام. كل المبالغ بالجنيه.', 'Selection is manual. Buyers who declined stay in the denominator. All amounts in EGP.')}</p>
    <div style={{ ...row, alignItems: 'start', gap: 24 }}>
      {arms.map((arm) => {
        const values = report.totals[arm];
        return <div key={arm} data-testid={'study-summary-' + arm} style={{ flex: '1 1 245px', minWidth: 0 }}>
          <strong>{t(...armLabels[arm])}</strong>
          {(Object.keys(labels) as (keyof Totals)[]).map((metric) => <div key={metric}
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontVariantNumeric: 'tabular-nums' }}>
            <span>{t(...labels[metric])}</span>
            <bdi dir="ltr"><span data-testid={'study-' + arm + '-' + metric}>{values[metric]}</span>
              {metric !== 'eligible' && !amounts.includes(metric) && (values.eligible ? '/' + values.eligible : ' / –')}
            </bdi>
          </div>)}
        </div>;
      })}
    </div>
    <p>{t('المبيعات حسب تاريخ الاتفاق في الفترة. تاريخ الإغلاق غير معروف. العمولة من إيصالات صفقات البيع المرتبطة فقط. العربون والرسوم منفصلين.',
      'Sales use in-window agreements. Close dates are unknown. Commission comes only from linked sale receipts. Deposits and fees are separate.')}</p>
    <div data-testid="study-gaps">
      {t('ملاحظات الدليل', 'Evidence gaps')} · {t('ناقص', 'Missing')} {gaps.missing} · {t('غير متطابق', 'Mismatched')} {gaps.mismatched}
      {' · '}{t('مكرر', 'Duplicate')} {gaps.duplicate} · {t('خارج الفترة', 'Outside window')} {gaps.outside} · {t('معلّق', 'Pending')} {gaps.pending}
    </div>
    {report.records.map((item) => <div key={item.callId} data-testid={'study-record-' + item.callId} style={{ marginBlock: 8 }}>
      <strong>{t(...armLabels[item.arm])}</strong> · {t('مكالمة', 'Call')} <bdi>{item.callId}</bdi> · <bdi>{item.calledAt}</bdi>
      {item.declined && ' · ' + t('رفض قبل الحجز', 'Declined before booking')}
      {item.viewingId && <div>{item.status && outcomes[item.status] ? t(...outcomes[item.status]) : t('راجع المعاينة', 'Check viewing')} · <bdi>{item.viewingId}</bdi></div>}
      {item.dealId && <div>{t('صفقة', 'Deal')} · <bdi>{item.dealId}</bdi></div>}
    </div>)}
  </div>;
};

type Props = { draft: Draft; approved: NonNullable<Draft['approved']>; onRevision: (revision: string) => void; setBusy: (busy: boolean) => void };

export const ViewingStudy = ({ draft, approved, onRevision, setBusy }: Props) => {
  const { t, dir } = useOfficeLanguage();
  const [report, setReport] = useState<Comparison>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(approved);
  const [selected, select] = useState('');
  const [form, edit] = useState(initial);
  const inFlight = useRef(false);
  const pending = report?.pending.find((item) => item.callId === selected);
  const call = pending ?? report?.calls.find((item) => item.callId === selected);
  const request = async (choice: typeof approved, enrollment?: Enrollment) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const reply = await callRoute<StudyReply>('/scripts', {
        action: 'study', versionId: choice.versionId, key: draft.key, revision: draft.revision, enrollment,
      });
      if (!reply.ok) return setFailed(true);
      onRevision(reply.revision);
      setVersion(choice);
      setReport(reply.study);
      select('');
      edit(initial);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const { sourceChannel, startsOn, endsOn } = version.fields;
  const toggle = (key: 'eligible' | 'qualified' | 'offered' | 'declined' | 'collected', label: string) =>
    <button data-testid={'study-' + key} aria-pressed={form[key]} onClick={() => {
      const next = { ...form, [key]: !form[key] };
      if (!next.offered) next.declined = false;
      if (!next.offered || next.declined) {
        next.viewingId = '';
        next.collected = false;
      }
      edit(next);
    }}>{form[key] ? '✓ ' : ''}{label}</button>;
  const cost = (field: 'travel' | 'time') => {
    const change = (event: unknown) => edit((current) => ({ ...current, [field]: readSerializedValue(event) ?? '' }));
    return <label style={{ flex: '1 1 160px', minWidth: 0 }}>{t(...labels[field])} ({t('جنيه', 'EGP')})
      <input data-testid={'study-' + field} value={form[field]} inputMode="numeric" onChange={change} onInput={change}
        style={{ display: 'block', width: '100%', boxSizing: 'border-box', padding: 6 }} />
    </label>;
  };
  const validCost = (value: string) => /^\d{1,7}$/.test(value) && Number(value) <= 1_000_000;
  return <div dir={dir} style={{ marginBlock: 12, overflowWrap: 'anywhere', minWidth: 0 }} onKeyDown={(event) => {
    if (event.key === 'Escape') { select(''); edit(initial); }
  }}>
    <button data-testid="study-open" aria-expanded={!!report} onClick={() => {
      if (!report) return request(version);
      setReport(undefined);
      select('');
      edit(initial);
    }}>
      {t('قارن عروض المعاينة', 'Compare viewing offers')}
    </button>
    {failed && <div role="alert">{t('تعذّر تحميل أو حفظ التجربة. راجع الصلاحيات وحدّث الصفحة.', 'Could not load or save the study. Check access and reload.')}</div>}
    {report && <div data-testid="study-report">
      <p>{t('محاكاة فقط. الرسوم الحقيقية والخصم عند الشراء والاسترداد متوقفين. أي تجربة حقيقية محتاجة موافقة على حجم العينة والأهلية والتوزيع وإعلان السعر والاسترداد وقواعد الإيقاف.',
        'Simulation only. Real charges, purchase credits and refunds are disabled. Any pilot needs approval for volume, eligibility, allocation, price disclosure, refunds and stop rules.')}</p>
      <div style={row}>
        {[approved, ...draft.history].map((choice) => <button key={choice.versionId} aria-pressed={choice.versionId === version.versionId}
          onClick={() => request(choice)}>{t('نسخة', 'Version')} <bdi>{choice.versionId.slice(0, 8)}</bdi></button>)}
        <button data-testid="study-refresh" onClick={() => request(version)}>{t('حدّث الدليل', 'Refresh evidence')}</button>
      </div>
      <div data-testid="study-source">
        <bdi>{version.versionId}</bdi> · {t('مصدر الفكرة', 'Source channel')} <bdi>{sourceChannel}</bdi> · {t('مكالمات تليفون فقط', 'Phone calls only')}
        <div>{t('بتوقيت القاهرة', 'Cairo dates')} · <bdi>{startsOn}</bdi> – <bdi>{endsOn}</bdi></div>
      </div>
      <p>{t('اختار مكالمة لمشتري خيالي مطابق للشروط. تخصيص النص أو مسودة واتساب مش دليل إنه سمعه أو اتعرض عليه سعر.',
        'Select a fictional buyer who meets the criteria. Assignment and WhatsApp drafts prove neither exposure nor an offer.')}</p>
      <div>{t('مكالمات متاحة بدون توزيع', 'Unallocated calls')} · {report.calls.length}</div>
      <div style={row}>
        {report.calls.map((item) => <button key={item.callId} data-testid={'study-call-' + item.callId} aria-pressed={selected === item.callId}
          style={{ maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
          onClick={() => { select(item.callId); edit(initial); }}>
          <bdi>{item.buyerId.slice(0, 8)}</bdi> · <bdi>{item.calledAt}</bdi> · {item.exposed ? t('سمع النص', 'Heard script') : t('تخصيص فقط', 'Assigned only')}
        </button>)}
      </div>
      <div style={row}>
        {report.pending.map(({ callId, enrollment }) => <button key={callId} data-testid={'study-complete-' + callId}
          aria-pressed={selected === callId} onClick={() => {
            select(callId);
            edit({ ...enrollment, travel: String(enrollment.travel), time: String(enrollment.time) });
          }}>
          {t('كمّل العرض المعلّق', 'Complete pending offer')} · <bdi>{callId.slice(0, 8)}</bdi> · {t(...armLabels[enrollment.arm])}
        </button>)}
      </div>
      {call && <div>
        <div>{t('مكالمة', 'Call')} <bdi>{call.callId}</bdi> · {t('مشتري', 'Buyer')} <bdi>{call.buyerId}</bdi></div>
        {!pending && <div style={row}>
          {toggle('eligible', t('مشتري خيالي مؤهل للتجربة', 'Fictional eligible buyer'))}
          {arms.map((arm) => <button key={arm} data-testid={'study-' + arm} aria-pressed={form.arm === arm}
            onClick={() => edit({ ...form, arm, collected: false })}>{form.arm === arm ? '✓ ' : ''}{t(...armLabels[arm])}</button>)}
        </div>}
        {call.exposed && <div style={row}>
          {!pending && toggle('qualified', t('محادثة مؤهلة', 'Qualified conversation'))}
          {!pending && toggle('offered', t('عرضت المعاينة', 'Offered viewing'))}
          {form.offered && toggle('declined', t('رفض قبل الحجز', 'Declined before booking'))}
        </div>}
        {form.offered && !form.declined && <div>
          {t('اربط حجز المشتري إن وجد', 'Link this buyer’s booking if available')}
          <div style={row}>{call.visits.map((visit) => <button key={visit.id} data-testid={'study-viewing-' + visit.id}
            aria-pressed={form.viewingId === visit.id} onClick={() => edit({ ...form, viewingId: form.viewingId === visit.id ? '' : visit.id, collected: false })}>
            {form.viewingId === visit.id ? '✓ ' : ''}<bdi>{visit.startsAt}</bdi> · <bdi>{visit.id.slice(0, 8)}</bdi>
          </button>)}</div>
          {form.viewingId && form.arm === 'paid' && toggle('collected', t('تحصيل افتراضي ١٬٠٠٠ جنيه', 'Simulated EGP 1,000 collected'))}
        </div>}
        <div style={row}>{cost('travel')}{cost('time')}</div>
        <p>{t('اكتب المبالغ بجنيهات صحيحة، وصفر لو مفيش تكلفة. تقدر تسجّل كل مشتري مرة واحدة للنسخة.',
          'Enter whole pounds, including zero for no cost. Save each buyer once per version.')}</p>
        <button data-testid="study-save" disabled={(!!pending && !form.declined && !form.viewingId) || !form.eligible || !form.arm || !validCost(form.travel) || !validCost(form.time)}
          onClick={() => form.arm && request(version, {
            ...form, eligible: true, arm: form.arm, callId: call.callId, buyerId: call.buyerId, calledAt: call.calledAt,
            versionId: version.versionId, travel: Number(form.travel), time: Number(form.time),
          })}>{t('احفظ المحاكاة', 'Save simulation')}</button>
        <button onClick={() => { select(''); edit(initial); }}>{t('إلغاء', 'Cancel')}</button>
      </div>}
      <Results report={report} />
    </div>}
  </div>;
};
