import { useEffect, useRef, useState } from 'react';

import { type PriorityAnswer, type PriorityBuyer, type PriorityCommand } from 'src/decisions/buyer-priority';
import { callRoute } from 'src/front-components/app-route';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';

type Report = Extract<PriorityAnswer, { ok: true }>;
type Comparison = NonNullable<Report['comparison']>;
const section = { paddingBlock: 10, borderTop: '1px solid #94a3b866' };
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBlock: 8 } as const;
const field = { font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, padding: '4px 8px', minHeight: 40, maxWidth: '100%', boxSizing: 'border-box' } as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal' } as const;

const usePriorityDisplay = () => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const date = (at: string) => new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium' });
  return { en, t, dir, date };
};

const Sources = ({ signals, prefix }: { signals: PriorityBuyer['signals']; prefix: string }) => {
  const { en, t, date } = usePriorityDisplay();
  return (
    <div>{signals.map((signal) => (
      <div key={[signal.kind, signal.id, signal.at, signal.label].join('|')}>
        <a data-testid={prefix + signal.id} href={`/object/${signal.kind}/${signal.id}`} target="_blank" rel="noopener noreferrer">
          {signal.kind === 'call' ? t('مكالمة', 'Call') : t('معاينة', 'Viewing')} · {widgetLabel(signal.label, en)} · {signal.kind === 'viewing' && t('آخر تحديث ', 'Last updated ')}{date(signal.at)} ↗
        </a>
        {signal.kind === 'viewing' && <>
          <div>{t('ميعاد المعاينة ·', 'Viewing time ·')} {signal.startsAt ? date(signal.startsAt) : t('مش معروف', 'Unknown')}</div>
          <div>{t('وقت تسجيل الحالة ·', 'Status recorded ·')} {signal.statusAt ? date(signal.statusAt) : t('مش معروف', 'Unknown')}</div>
          {signal.premature &&
            <div>{t('الحضور اتسجّل قبل الميعاد، فمش محسوب.', 'Attendance was recorded before the viewing and does not count.')}</div>}
        </>}
      </div>
    ))}</div>
  );
};

const Shortlists = ({ buyers }: { buyers: PriorityBuyer[] }) => {
  const { t } = useOfficeLanguage();
  return (
    <div style={{ ...row, alignItems: 'flex-start' }}>
      {(['manual', 'selected'] as const).map((key) => {
        const list = buyers.filter((buyer) => buyer[key]);
        return (
          <div key={key} style={{ flex: '1 1 140px', minWidth: 0 }} data-testid={'priority-list-' + key}>
            <strong>{key === 'manual' ? t('HOT اليدوي', 'Manual HOT picks') : t('ترشيح الأدلة', 'Evidence-based picks')} · {list.length}</strong>
            {!list.length && <div>{t('مفيش ترشيحات', 'No picks')}</div>}
            {list.map((buyer) => (
              <div key={buyer.id}>
                <a href={'/object/person/' + buyer.id} target="_blank" rel="noopener noreferrer"><bdi>{buyer.name}</bdi> ↗</a>
                {buyer.manual && buyer.selected && t(' · في الاتنين', ' · In both lists')}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};

const Assessment = ({ buyer, frozen = false }: { buyer: PriorityBuyer; frozen?: boolean }) => {
  const { en, t, date } = usePriorityDisplay();
  const heat: Record<string, string> = { HOT: t('سخن', 'Hot'), WARM: t('دافي', 'Warm'), RESEARCHING: t('بيدوّر بس', 'Just researching') };
  const choice = buyer.manual && buyer.history.find((entry) => entry.hot);
  return (
    <div>
      <strong><bdi>{buyer.name || t('مشتري بدون اسم', 'Unnamed buyer')}</bdi></strong> {t('· الجدية المسجّلة', '· Recorded interest')} {heat[buyer.temperature ?? ''] ?? t('مش معروفة', 'Unknown')}
      <div>{t('الاختيار اليدوي ·', 'Manual selection ·')} <strong>{buyer.manual ? 'HOT' : t('مش مختار', 'Not selected')}</strong></div>
      {choice && <div><bdi>{choice.reason}</bdi> · <bdi>{choice.by}</bdi> · {date(choice.at)}</div>}
      <div>{t('حسب الأدلة ·', 'Based on evidence ·')} <strong>{buyer.selected ? t('مرشّح', 'Recommended') : t('مش مرشّح', 'Not recommended')}</strong> · {buyer.reason.split(' · ').map((reason) => widgetLabel(reason, en)).join(' · ')}</div>
      {buyer.manual !== buyer.selected && <div>{buyer.manual ? t('الاختيار اليدوي لوحده مش دليل على الاهتمام.', 'Manual selection alone does not establish interest.') : t('الأدلة بترشّحه من غير اختيار يدوي.', 'The evidence supports this buyer without a manual selection.')}</div>}
      {buyer.signals.length > 0 && <div>{t('الأدلة من الأحدث للأقدم', 'Evidence, newest first')}</div>}
      <Sources signals={buyer.signals} prefix={frozen ? 'priority-frozen-' : 'priority-source-'} />
      {!frozen && <div>{t('الخطوة الجاية ·', 'Next step ·')} {widgetLabel(buyer.next, en)}</div>}
    </div>
  );
};

const Choice = ({ buyer, busy, send }: { buyer: PriorityBuyer; busy: boolean; send: (command: PriorityCommand) => void }) => {
  const { t } = useOfficeLanguage();
  const [reason, setReason] = useState('');
  const draft = useRef('');
  const change = (value: string) => {
    draft.current = value;
    setReason(value);
  };
  const input = (event: unknown) => {
    const value = readSerializedValue(event);
    if (value !== undefined) change(value);
  };
  return (
    <div style={row}>
      <label style={{ flex: '1 1 200px', minWidth: 0 }}>
        {buyer.manual ? t('سبب إلغاء الأولوية', 'Reason for removing priority') : t('سبب الأولوية', 'Reason for priority')} {t('· لحد ٢٠٠ حرف', '· Up to 200 characters')}
        <input dir="auto" style={{ ...field, width: '100%' }} data-testid="priority-reason" disabled={busy}
          value={reason} maxLength={200} onInput={input} onChange={input}
          onKeyDown={(event) => { if (event.key === 'Escape') change(''); }} />
      </label>
      <button type="button" style={button} data-testid="priority-mark" disabled={busy || !reason.trim() || reason.length > 200}
        onClick={() => {
          if (draft.current.trim()) send({ action: 'mark', buyerId: buyer.id, hot: !buyer.manual, reason: draft.current.trim() });
        }}>
        {buyer.manual ? t('الغِ أولوية النهارده', 'Remove today’s priority') : t('علّم HOT النهارده', 'Mark HOT today')}
      </button>
    </div>
  );
};

const Cohort = ({ title, counts, id }: { title: string; counts: Comparison['manual']; id: string }) => {
  const { t } = useOfficeLanguage();
  return (
    <div data-testid={id} style={section}>
      <strong>{title} · {counts.total}</strong>
      <div>{counts.observed ? t(`حضر ${counts.held} من ${counts.observed} متابعتهم كاملة`, `${counts.held} of ${counts.observed} buyers with complete follow-up attended`) : counts.total ? t('مفيش متابعة كاملة لسه', 'No complete follow-ups yet') : t('مفيش مشترين في المجموعة', 'No buyers in this group')}</div>
      <div>{t('النتيجة لسه مش معروفة ·', 'Outcome unknown ·')} {counts.unknown}</div>
    </div>
  );
};

const Results = ({ comparison }: { comparison: Comparison }) => {
  const { t, date } = usePriorityDisplay();
  const [open, setOpen] = useState(false);
  const { at, until, eligible, overlap, manual, evidence, rows } = comparison;
  return (
    <div data-testid="priority-comparison">
      <strong>{t('وقت الترتيب ·', 'Ranked at ·')} {date(at)}</strong>
      <div>{eligible} {t('مشتري مؤهل ·', eligible === 1 ? 'eligible buyer ·' : 'eligible buyers ·')} {overlap} {t('في المجموعتين', 'in both groups')}</div>
      <Shortlists buyers={rows} />
      <div>{t('بنحسب كل مشتري مرة واحدة لو حضر معاينة بعد الترتيب وخلال ٣٠ يوم لحد', 'Each buyer counts once if they attended a viewing in the 30 days after ranking, through')} {date(until)}{t('. لازم ميعاد المعاينة وتسجيل الحضور يكونوا جوّه المدة. بناخد آخر حالة اتسجّلت خلالها. الحجز والإلغاء والغياب مش حضور.', '. Both the viewing and the attendance record must fall within this period. We use the last status recorded during it. Bookings, cancellations and no-shows do not count as attendance.')}</div>
      <Cohort title={t('اختيار HOT اليدوي', 'Manual HOT picks')} counts={manual} id="priority-manual" />
      <Cohort title={t('ترشيح الأدلة', 'Evidence-based picks')} counts={evidence} id="priority-evidence" />
      <div>{t('بنقارن الحضور بين اللي كملوا ٣٠ يوم بس. المتابعة الناقصة مش غياب.', 'We compare attendance only after 30 days of follow-up. Incomplete follow-up does not count as absence.')}</div>
      <div>{Math.min(manual.observed, evidence.observed) < 10 && t('أقل من ١٠ بمتابعة كاملة في مجموعة على الأقل. العينة مش كفاية للحكم. ', 'At least one group has fewer than 10 complete follow-ups. The sample is too small to draw conclusions. ')}{t('الأعداد لوحدها ما تثبتش إن طريقة أحسن.', 'Counts alone cannot establish which method works better.')}</div>
      <div>{t('لو سجلين اتدمجوا بنحسبهم مشتري واحد، وبنحتفظ بترشيحاتهم وقت الترتيب.', 'Merged records count as one buyer. We keep both selections from the original ranking.')}</div>
      <button type="button" style={button} data-testid="priority-outcomes" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('اخفِ التفاصيل', 'Hide details') : t('راجع الترتيب والحضور لكل مشتري', 'Review ranking and attendance by buyer')}
      </button>
      {open && rows.map((buyer) => (
        <div key={buyer.id} data-testid={'priority-outcome-' + buyer.id} style={section}>
          <Assessment buyer={buyer} frozen />
          <strong>{t('بعد الترتيب ·', 'After ranking ·')} {buyer.held === null ? t('النتيجة لسه مش معروفة', 'Outcome unknown') : buyer.held ? t('حضر', 'Attended') : t('مفيش حضور مسجّل', 'No attendance recorded')}</strong>
          <Sources signals={buyer.viewings} prefix="priority-viewing-" />
        </div>
      ))}
    </div>
  );
};

export const BuyerPriority = ({ recordId }: { recordId: string }) => {
  const { en, t, dir, date } = usePriorityDisplay();
  const [answer, setAnswer] = useState<PriorityAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [others, setOthers] = useState(false);
  const pending = useRef(false);
  const send = async (command: PriorityCommand) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setStatus('');
    try {
      const result = await callRoute<PriorityAnswer>('/buyer-priority', { ...command });
      setAnswer(result);
      if (result.ok && command.action !== 'read') {
        setStatus(command.action === 'save' ? t('اتحفظ الترتيب للمقارنة.', 'Ranking saved for comparison.') : t('اتسجّل القرار من غير ما تتغير الجدية.', 'Decision recorded. Interest level unchanged.'));
      }
    } catch {
      setAnswer({ ok: false, reason: command.action === 'read' ? t('تعذّر تحميل الأولوية. جرّب تاني.', 'Could not load priorities. Try again.') : t('مش متأكدين إن القرار اتحفظ. حدّث وراجع السجل قبل ما تعيد المحاولة.', 'Could not confirm the decision was saved. Refresh and check the history before retrying.') });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const data = answer?.ok ? answer : null;
  useEffect(() => {
    if (!data) return;
    const delay = Date.parse(data.expiresAt) - Date.parse(data.now);
    const timer = setTimeout(() => void send({ action: 'read', snapshotId: data.comparison?.id }), Math.max(1000, delay));
    return () => clearTimeout(timer);
  }, [data]);

  const close = () => {
    setAnswer(null);
    setStatus('');
    setOthers(false);
  };
  const current = data?.buyers.find((buyer) => buyer.id === recordId);
  return (
    <div dir={dir} style={{ ...section, direction: dir, overflowWrap: 'anywhere' }}>
      <div style={row}>
        <button type="button" data-testid="priority-open" style={button} disabled={busy} aria-expanded={!!data}
          onClick={() => data ? close() : void send({ action: 'read' })}>
          {data ? t('اخفِ أولوية المشترين اليوم', 'Hide today’s buyer priorities') : t('أولوية المشترين اليوم', 'Today’s buyer priorities')}
        </button>
        {data && <button type="button" style={button} disabled={busy} onClick={() => void send({ action: 'read', snapshotId: data.comparison?.id })}>{t('حدّث الأولوية', 'Refresh priorities')}</button>}
      </div>
      {(busy || status) && <div role="status">{busy ? t('لحظة…', 'Please wait…') : status}</div>}
      {answer && !answer.ok && <div role="alert">{widgetLabel(answer.reason, en)}</div>}
      {data && <>
        <div>{t('بتوقيت القاهرة ·', 'Cairo time ·')} {date(data.now)}{t('. الاختيار اليدوي بينتهي مع بداية يوم جديد ومش بيغيّر الجدية.', '. Manual picks expire at midnight and leave recorded interest unchanged.')}</div>
        <div>{t('بنرشّح لو في آخر ٣٠ يوم المشتري أبدى اهتمام أو حجز معاد في مكالمة أو حضر معاينة. بنستبعد لو فيه رفض أو رقم غلط أو إلغاء معاينة أو غياب في نفس الفترة.', 'We recommend buyers who showed interest or booked an appointment on a call, or attended a viewing, in the past 30 days. We exclude anyone with a rejection, wrong number, cancellation or no-show in that period.')}</div>
        <div>{t('ميعاد المعاينة غير وقت تسجيل حالتها. الحجز لوحده أو حالة قديمة من غير تاريخ تسجيل مش دليل حضور.', 'The viewing time and the time its status was recorded can differ. A booking or an undated status alone does not establish attendance.')}</div>
        <Shortlists buyers={data.buyers} />
        {current ? (
          <div style={section} data-testid="priority-current">
            <Assessment buyer={current} />
            <button type="button" style={button} data-testid="priority-next" disabled={busy} onClick={close}>{t('ارجع للطلب والعروض', 'Back to request and listings')}</button>
            {data.canWrite && <Choice key={String(current.manual)} buyer={current} busy={busy} send={send} />}
            <div data-testid="priority-history">
              <strong>{t('سجل الاختيارات', 'Selection history')}</strong>
              {!current.history.length && <div>{t('مفيش قرار يدوي مسجّل.', 'No manual decisions recorded.')}</div>}
              {current.history.map((choice, index) => (
                <div key={index}>{date(choice.at)} · <bdi>{choice.by}</bdi> · {choice.hot ? t('اختار HOT', 'Marked HOT') : t('لغى الأولوية', 'Removed priority')} · <bdi>{choice.reason}</bdi></div>
              ))}
            </div>
          </div>
        ) : <div>{data.buyers.length ? t('العميل ده خارج قائمة المشترين النشطين.', 'This customer is outside the active buyer list.') : t('مفيش مشترين نشطين. سجّل مرحلة المشتري الأول.', 'No active buyers. Set a buyer stage first.')}</div>}
        {!data.canWrite && <div>{t('للعرض بس حسب صلاحياتك.', 'Your permissions allow viewing only.')}</div>}
        <div style={section}>
          <strong>{t('المشترين النشطين ·', 'Active buyers ·')} {data.buyers.length}</strong>
          <div>{t('كل مشتري له مرحلة، ما عدا الصفقة والعميل اللي ضاع. بنحسب السجل المدموج مرة واحدة.', 'Includes buyers with a stage other than Deal or Lost. Merged records count once.')}</div>
          {data.buyers.length > (current ? 1 : 0) && <>
            <button type="button" style={button} data-testid="priority-buyers" aria-expanded={others} onClick={() => setOthers(!others)}>
              {others ? t('اخفِ باقي المشترين', 'Hide other buyers') : t('راجع باقي المشترين', 'Review other buyers')}
            </button>
            {others && data.buyers.filter((buyer) => buyer.id !== recordId).map((buyer) => (
              <div key={buyer.id} style={section} data-testid={'priority-buyer-' + buyer.id}>
                <Assessment buyer={buyer} />
                <a href={'/object/person/' + buyer.id} target="_blank" rel="noopener noreferrer">{t('افتح ملف', 'Open record for')} <bdi>{buyer.name || t('المشتري', 'buyer')}</bdi> ↗</a>
              </div>
            ))}
          </>}
        </div>
        <div style={section}>
          <strong>{t('مقارنة الحضور بعد ٣٠ يوم', 'Compare attendance after 30 days')}</strong>
          <div>{t('راجع ترشيحات الأدلة الأول، وبعدها راجع أسباب الاختيارات اليدوية اللي مش مدعومة قبل المتابعة.', 'Review evidence-based picks first. Check the reasons for unsupported manual picks before following up.')}</div>
          <div>{t('الحفظ بيثبّت نفس المشترين وأدلتهم للطريقتين وقت الحفظ. بعدها بنحدّث الحضور بس.', 'Saving fixes the same buyers and evidence for both methods at that moment. Only attendance updates afterward.')}</div>
          {data.canWrite && data.buyers.length > 0 && <button type="button" style={button} data-testid="priority-save" disabled={busy}
            onClick={() => void send({ action: 'save' })}>{t('احفظ ترتيب دلوقتي للمقارنة', 'Save current ranking for comparison')}</button>}
          {data.snapshots.length > 0 ? (
            <label style={row}>{t('الترتيب المحفوظ', 'Saved ranking')}
              <select data-testid="priority-snapshots" style={{ ...field, minWidth: 0 }} disabled={busy} value={data.comparison?.id ?? ''}
                onChange={(event) => {
                  const snapshotId = readSerializedValue(event);
                  if (snapshotId) void send({ action: 'read', snapshotId });
                }}>
                {data.snapshots.map((snapshot) => <option dir="auto" key={snapshot.id} value={snapshot.id}>{date(snapshot.at)} · {snapshot.by}</option>)}
              </select>
            </label>
          ) : <div>{t('لسه مفيش ترتيب محفوظ. مفيش نتائج نقدر نقارنها.', 'No saved ranking yet. There are no results to compare.')}</div>}
          {data.comparison && <Results comparison={data.comparison} />}
        </div>
      </>}
    </div>
  );
};
