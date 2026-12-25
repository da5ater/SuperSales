import { useEffect, useRef, useState } from 'react';

import { type PriorityAnswer, type PriorityBuyer, type PriorityCommand } from 'src/decisions/buyer-priority';
import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';

type Report = Extract<PriorityAnswer, { ok: true }>;
type Comparison = NonNullable<Report['comparison']>;
const date = (at: string) => new Date(at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium' });
const heat: Record<string, string> = { HOT: 'سخن', WARM: 'دافي', RESEARCHING: 'بيدوّر بس' };
const section = { paddingBlock: 10, borderTop: '1px solid #94a3b866' };
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBlock: 8 } as const;
const field = { font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, padding: '4px 8px', minHeight: 40, maxWidth: '100%', boxSizing: 'border-box' } as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal' } as const;

const Sources = ({ signals, prefix }: { signals: PriorityBuyer['signals']; prefix: string }) => (
  <div>{signals.map((signal) => (
    <div key={[signal.kind, signal.id, signal.at, signal.label].join('|')}>
      <a data-testid={prefix + signal.id} href={`/object/${signal.kind}/${signal.id}`} target="_blank" rel="noopener noreferrer">
        {signal.kind === 'call' ? 'مكالمة' : 'معاينة'} · {signal.label} · {signal.kind === 'viewing' && 'آخر تحديث '}{date(signal.at)} ↗
      </a>
      {signal.kind === 'viewing' && <>
        <div>ميعاد المعاينة · {signal.startsAt ? date(signal.startsAt) : 'مش معروف'}</div>
        <div>وقت تسجيل الحالة · {signal.statusAt ? date(signal.statusAt) : 'مش معروف'}</div>
        {signal.premature &&
          <div>الحضور اتسجّل قبل الميعاد، فمش محسوب.</div>}
      </>}
    </div>
  ))}</div>
);

const Shortlists = ({ buyers }: { buyers: PriorityBuyer[] }) => (
  <div style={{ ...row, alignItems: 'flex-start' }}>
    {(['manual', 'selected'] as const).map((key) => {
      const list = buyers.filter((buyer) => buyer[key]);
      return (
        <div key={key} style={{ flex: '1 1 140px', minWidth: 0 }} data-testid={'priority-list-' + key}>
          <strong>{key === 'manual' ? 'HOT اليدوي' : 'ترشيح الأدلة'} · {list.length}</strong>
          {!list.length && <div>مفيش ترشيحات</div>}
          {list.map((buyer) => (
            <div key={buyer.id}>
              <a href={'/object/person/' + buyer.id} target="_blank" rel="noopener noreferrer"><bdi>{buyer.name}</bdi> ↗</a>
              {buyer.manual && buyer.selected && ' · في الاتنين'}
            </div>
          ))}
        </div>
      );
    })}
  </div>
);

const Assessment = ({ buyer, frozen = false }: { buyer: PriorityBuyer; frozen?: boolean }) => {
  const choice = buyer.manual && buyer.history.find((entry) => entry.hot);
  return (
    <div>
      <strong><bdi>{buyer.name || 'مشتري بدون اسم'}</bdi></strong> · الجدية المسجّلة {heat[buyer.temperature ?? ''] ?? 'مش معروفة'}
      <div>الاختيار اليدوي · <strong>{buyer.manual ? 'HOT' : 'مش مختار'}</strong></div>
      {choice && <div><bdi>{choice.reason}</bdi> · <bdi>{choice.by}</bdi> · {date(choice.at)}</div>}
      <div>حسب الأدلة · <strong>{buyer.selected ? 'مرشّح' : 'مش مرشّح'}</strong> · {buyer.reason}</div>
      {buyer.manual !== buyer.selected && <div>{buyer.manual ? 'الاختيار اليدوي لوحده مش دليل على الاهتمام.' : 'الأدلة بترشّحه من غير اختيار يدوي.'}</div>}
      {buyer.signals.length > 0 && <div>الأدلة من الأحدث للأقدم</div>}
      <Sources signals={buyer.signals} prefix={frozen ? 'priority-frozen-' : 'priority-source-'} />
      {!frozen && <div>الخطوة الجاية · {buyer.next}</div>}
    </div>
  );
};

const Choice = ({ buyer, busy, send }: { buyer: PriorityBuyer; busy: boolean; send: (command: PriorityCommand) => void }) => {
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
        {buyer.manual ? 'سبب إلغاء الأولوية' : 'سبب الأولوية'} · لحد ٢٠٠ حرف
        <input style={{ ...field, width: '100%' }} data-testid="priority-reason" disabled={busy}
          value={reason} maxLength={200} onInput={input} onChange={input}
          onKeyDown={(event) => { if (event.key === 'Escape') change(''); }} />
      </label>
      <button type="button" style={button} data-testid="priority-mark" disabled={busy || !reason.trim() || reason.length > 200}
        onClick={() => {
          if (draft.current.trim()) send({ action: 'mark', buyerId: buyer.id, hot: !buyer.manual, reason: draft.current.trim() });
        }}>
        {buyer.manual ? 'الغِ أولوية النهارده' : 'علّم HOT النهارده'}
      </button>
    </div>
  );
};

const Cohort = ({ title, counts, id }: { title: string; counts: Comparison['manual']; id: string }) => (
  <div data-testid={id} style={section}>
    <strong>{title} · {counts.total}</strong>
    <div>{counts.observed ? `حضر ${counts.held} من ${counts.observed} متابعتهم كاملة` : counts.total ? 'مفيش متابعة كاملة لسه' : 'مفيش مشترين في المجموعة'}</div>
    <div>النتيجة لسه مش معروفة · {counts.unknown}</div>
  </div>
);

const Results = ({ comparison }: { comparison: Comparison }) => {
  const [open, setOpen] = useState(false);
  const { at, until, eligible, overlap, manual, evidence, rows } = comparison;
  return (
    <div data-testid="priority-comparison">
      <strong>وقت الترتيب · {date(at)}</strong>
      <div>{eligible} مشتري مؤهل · {overlap} في المجموعتين</div>
      <Shortlists buyers={rows} />
      <div>بنحسب كل مشتري مرة واحدة لو حضر معاينة بعد الترتيب وخلال ٣٠ يوم لحد {date(until)}. لازم ميعاد المعاينة وتسجيل الحضور يكونوا جوّه المدة. بناخد آخر حالة اتسجّلت خلالها. الحجز والإلغاء والغياب مش حضور.</div>
      <Cohort title="اختيار HOT اليدوي" counts={manual} id="priority-manual" />
      <Cohort title="ترشيح الأدلة" counts={evidence} id="priority-evidence" />
      <div>بنقارن الحضور بين اللي كملوا ٣٠ يوم بس. المتابعة الناقصة مش غياب.</div>
      <div>{Math.min(manual.observed, evidence.observed) < 10 && 'أقل من ١٠ بمتابعة كاملة في مجموعة على الأقل. العينة مش كفاية للحكم. '}الأعداد لوحدها ما تثبتش إن طريقة أحسن.</div>
      <div>لو سجلين اتدمجوا بنحسبهم مشتري واحد، وبنحتفظ بترشيحاتهم وقت الترتيب.</div>
      <button type="button" style={button} data-testid="priority-outcomes" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'اخفِ التفاصيل' : 'راجع الترتيب والحضور لكل مشتري'}
      </button>
      {open && rows.map((buyer) => (
        <div key={buyer.id} data-testid={'priority-outcome-' + buyer.id} style={section}>
          <Assessment buyer={buyer} frozen />
          <strong>بعد الترتيب · {buyer.held === null ? 'النتيجة لسه مش معروفة' : buyer.held ? 'حضر' : 'مفيش حضور مسجّل'}</strong>
          <Sources signals={buyer.viewings} prefix="priority-viewing-" />
        </div>
      ))}
    </div>
  );
};

export const BuyerPriority = ({ recordId }: { recordId: string }) => {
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
        setStatus(command.action === 'save' ? 'اتحفظ الترتيب للمقارنة.' : 'اتسجّل القرار من غير ما تتغير الجدية.');
      }
    } catch {
      setAnswer({ ok: false, reason: command.action === 'read' ? 'تعذّر تحميل الأولوية. جرّب تاني.' : 'مش متأكدين إن القرار اتحفظ. حدّث وراجع السجل قبل ما تعيد المحاولة.' });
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
    <div dir="rtl" style={{ ...section, direction: 'rtl', overflowWrap: 'anywhere' }}>
      <div style={row}>
        <button type="button" data-testid="priority-open" style={button} disabled={busy} aria-expanded={!!data}
          onClick={() => data ? close() : void send({ action: 'read' })}>
          {data ? 'اخفِ أولوية المشترين اليوم' : 'أولوية المشترين اليوم'}
        </button>
        {data && <button type="button" style={button} disabled={busy} onClick={() => void send({ action: 'read', snapshotId: data.comparison?.id })}>حدّث الأولوية</button>}
      </div>
      {(busy || status) && <div role="status">{busy ? 'لحظة…' : status}</div>}
      {answer && !answer.ok && <div role="alert">{answer.reason}</div>}
      {data && <>
        <div>بتوقيت القاهرة · {date(data.now)}. الاختيار اليدوي بينتهي مع بداية يوم جديد ومش بيغيّر الجدية.</div>
        <div>بنرشّح لو في آخر ٣٠ يوم المشتري أبدى اهتمام أو حجز معاد في مكالمة أو حضر معاينة. بنستبعد لو فيه رفض أو رقم غلط أو إلغاء معاينة أو غياب في نفس الفترة.</div>
        <div>ميعاد المعاينة غير وقت تسجيل حالتها. الحجز لوحده أو حالة قديمة من غير تاريخ تسجيل مش دليل حضور.</div>
        <Shortlists buyers={data.buyers} />
        {current ? (
          <div style={section} data-testid="priority-current">
            <Assessment buyer={current} />
            <button type="button" style={button} data-testid="priority-next" disabled={busy} onClick={close}>ارجع للطلب والعروض</button>
            {data.canWrite && <Choice key={String(current.manual)} buyer={current} busy={busy} send={send} />}
            <div data-testid="priority-history">
              <strong>سجل الاختيارات</strong>
              {!current.history.length && <div>مفيش قرار يدوي مسجّل.</div>}
              {current.history.map((choice, index) => (
                <div key={index}>{date(choice.at)} · <bdi>{choice.by}</bdi> · {choice.hot ? 'اختار HOT' : 'لغى الأولوية'} · <bdi>{choice.reason}</bdi></div>
              ))}
            </div>
          </div>
        ) : <div>{data.buyers.length ? 'العميل ده خارج قائمة المشترين النشطين.' : 'مفيش مشترين نشطين. سجّل مرحلة المشتري الأول.'}</div>}
        {!data.canWrite && <div>للعرض بس حسب صلاحياتك.</div>}
        <div style={section}>
          <strong>المشترين النشطين · {data.buyers.length}</strong>
          <div>كل مشتري له مرحلة، ما عدا الصفقة والعميل اللي ضاع. بنحسب السجل المدموج مرة واحدة.</div>
          {data.buyers.length > (current ? 1 : 0) && <>
            <button type="button" style={button} data-testid="priority-buyers" aria-expanded={others} onClick={() => setOthers(!others)}>
              {others ? 'اخفِ باقي المشترين' : 'راجع باقي المشترين'}
            </button>
            {others && data.buyers.filter((buyer) => buyer.id !== recordId).map((buyer) => (
              <div key={buyer.id} style={section} data-testid={'priority-buyer-' + buyer.id}>
                <Assessment buyer={buyer} />
                <a href={'/object/person/' + buyer.id} target="_blank" rel="noopener noreferrer">افتح ملف <bdi>{buyer.name || 'المشتري'}</bdi> ↗</a>
              </div>
            ))}
          </>}
        </div>
        <div style={section}>
          <strong>مقارنة الحضور بعد ٣٠ يوم</strong>
          <div>راجع ترشيحات الأدلة الأول، وبعدها راجع أسباب الاختيارات اليدوية اللي مش مدعومة قبل المتابعة.</div>
          <div>الحفظ بيثبّت نفس المشترين وأدلتهم للطريقتين وقت الحفظ. بعدها بنحدّث الحضور بس.</div>
          {data.canWrite && data.buyers.length > 0 && <button type="button" style={button} data-testid="priority-save" disabled={busy}
            onClick={() => void send({ action: 'save' })}>احفظ ترتيب دلوقتي للمقارنة</button>}
          {data.snapshots.length > 0 ? (
            <label style={row}>الترتيب المحفوظ
              <select data-testid="priority-snapshots" style={{ ...field, minWidth: 0 }} disabled={busy} value={data.comparison?.id ?? ''}
                onChange={(event) => {
                  const snapshotId = readSerializedValue(event);
                  if (snapshotId) void send({ action: 'read', snapshotId });
                }}>
                {data.snapshots.map((snapshot) => <option key={snapshot.id} value={snapshot.id}>{date(snapshot.at)} · {snapshot.by}</option>)}
              </select>
            </label>
          ) : <div>لسه مفيش ترتيب محفوظ. مفيش نتائج نقدر نقارنها.</div>}
          {data.comparison && <Results comparison={data.comparison} />}
        </div>
      </>}
    </div>
  );
};
