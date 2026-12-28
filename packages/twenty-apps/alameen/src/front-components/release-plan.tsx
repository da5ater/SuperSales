import { useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type ReleaseChange, type ReleaseState } from 'src/jobs/accepted-release';
import { type CollectionReport } from 'src/jobs/collection-gap';
import { type Assumptions, type ReelCohort, releaseDefaults, releasePlan } from 'src/jobs/release-plan';

const row = { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' } as const;
const block = { display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid #94a3b866', paddingBlock: 10 } as const;
const control = {
  font: 'inherit', color: 'inherit', background: 'transparent', borderRadius: 6,
  padding: '4px 8px', border: '1px solid #94a3b888', boxSizing: 'border-box', maxWidth: '100%', minHeight: 40,
} as const;
const button = { ...control, cursor: 'pointer' };
const format = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 10 });

const Field = ({ name, label, value, update, disabled, kind = 'decimal' }: {
  name: string; label: string; value: string; update: (value: string) => void;
  disabled: boolean; kind?: 'date' | 'text' | 'decimal';
}) => {
  const edit = (event: unknown) => {
    const next = readSerializedValue(event);
    if (next !== undefined) update(next);
  };
  return (
    <label style={{ display: 'flex', flexDirection: 'column', flex: '1 1 165px', minWidth: 0, gap: 4 }}>
      <span>{label}</span>
      <input type={kind === 'date' ? 'date' : 'text'} inputMode={kind === 'decimal' ? 'decimal' : undefined}
        dir={kind === 'text' ? 'auto' : 'ltr'} style={control} data-testid={'release-' + name}
        aria-label={label} maxLength={name === 'cohort-source' ? 240 : 48}
        disabled={disabled} value={value} onInput={edit} onChange={edit} />
    </label>
  );
};

const blank: ReelCohort = {
  source: '', start: '', end: '', through: '', viewers: '', qualified: '', held: '', deals: '', releases: '',
};

export const ReleasePlan = ({ report, release }: { report: CollectionReport; release: ReleaseState }) => {
  const { t, dir } = useOfficeLanguage();
  const { worksheet, month, day } = report;
  const { gap, mode, measured } = worksheet;
  const [state, setState] = useState(release);
  const saved = state.accepted;
  const sameUnits = saved?.mode === mode && saved.month === month;
  const current = sameUnits && saved.day === day && saved.target === report.target && saved.gap === gap;
  const initial = sameUnits ? saved : null;
  const [draft, setDraft] = useState(() => initial?.draft ?? releaseDefaults(report));
  const [cohort, setCohort] = useState(initial?.cohort);
  const [math, setMath] = useState(false);
  const [editing, setEditing] = useState(!current);
  const [status, setStatus] = useState<'idle' | 'saving' | 'conflict' | 'failed'>('idle');
  const busy = status === 'saving';
  const locked = !editing || busy;
  const plan = releasePlan(report, draft, cohort);
  const previous = saved && releasePlan({
    ...report, target: saved.target, day: saved.day, worksheet: { ...worksheet, gap: saved.gap, mode: saved.mode },
  }, saved.draft, saved.cohort);
  const cancel = () => {
    if (busy || !editing) return;
    setDraft(initial?.draft ?? releaseDefaults(report));
    setCohort(initial?.cohort);
    setEditing(!current);
    setStatus('idle');
  };
  const accept = async () => {
    if (locked || !state.canAccept || !gap || report.target === null || (plan.status !== 'ready' && plan.status !== 'covered')) return;
    setStatus('saving');
    const change: ReleaseChange = {
      revision: state.revision,
      acceptRelease: {
        month, day, mode, target: report.target, gap, draft,
        ...(cohort && { cohort }),
      },
    };
    const result = await callRoute<{ saved: true; release: ReleaseState } | { saved: false }>('/monthly-target', change)
      .catch(() => null);
    if (!result?.saved || !result.release?.accepted) {
      setStatus(result ? 'conflict' : 'failed');
      return;
    }
    setState(result.release);
    setDraft(result.release.accepted.draft);
    setCohort(result.release.accepted.cohort);
    setEditing(false);
    setStatus('idle');
  };
  const cash = mode === 'cash';
  const units = cash ? t('ج', 'EGP') : t('صفقات', 'deals');
  const labels = {
    deals: t('صفقات مقفولة', 'Closed deals'), held: t('معاينات بحضور المشتري', 'Held viewings'),
    qualified: t('محادثات مؤهلة', 'Qualified conversations'), viewers: t('مشاهدين مؤهلين جدد', 'New eligible viewers'),
    releases: t('منشورات', 'Releases'), shoots: t('جلسات تصوير', 'Shoots'),
  };
  const assumptions = {
    pipeline: t('من صفقات قيد التنفيذ', 'Existing pipeline') + ' · ' + units,
    other: t('من مصادر تانية', 'Other sources') + ' · ' + units,
    commission: t('عمولة محصّلة لكل صفقة بالجنيه', 'Gross EGP collected per deal'),
    close: t('من الحضور للإغلاق %', 'Held to closed %'),
    held: t('من التأهيل للحضور %', 'Qualified to held %'),
    qualified: t('من المشاهدة المؤهلة للمحادثة المؤهلة %', 'Eligible viewer to qualified %'),
    viewers: t('مشاهدين مؤهلين جدد لكل منشور', 'New eligible viewers per release'),
    yield: t('منشورات لكل جلسة تصوير', 'Releases per shoot'),
    capacity: t('جلسات متاحة في الأسبوع (٠–٧)', 'Available shoots per week (0–7)'),
    lag: cash ? t('أيام من النشر للإغلاق والتحصيل', 'Days from release to close and collect')
      : t('أيام من النشر للإغلاق', 'Days from release to close'),
  };
  const fields = (names: (keyof Assumptions)[]) => (
    <div style={{ ...row, alignItems: 'end' }}>
      {names.map((name) => {
        const measuredHere = plan.evidence.state === 'mature' && name in plan.evidence.rates
          && (name === 'close' || name === 'held' || name === 'qualified' || name === 'viewers') && plan.evidence.rates[name];
        return measuredHere ? null : <Field key={name} name={name} label={assumptions[name]} disabled={locked}
          value={draft[name]} update={(value) => setDraft((previous) => ({ ...previous, [name]: value }))} />;
      })}
    </div>
  );
  const sourceLabels = {
    source: t('مرجع المصدر', 'Source reference'), start: t('أول يوم نشر', 'First release date'),
    end: t('آخر يوم نشر', 'Last release date'), through: t('آخر يوم متابعة', 'Observed through'),
    viewers: labels.viewers, qualified: labels.qualified, held: labels.held, deals: labels.deals, releases: labels.releases,
  };
  const messages = {
    gap: t('راجع المبالغ. عدد الصفقات لازم يبقى عدد صحيح ومفيش قيم سالبة.', 'Use non-negative amounts and whole counts for deals.'),
    calendar: t('اكتب عدد أيام صحيح من صفر، ومن صفر لسبع جلسات في الأسبوع.', 'Enter whole days from zero and 0–7 shoots per week.'),
    cohort: t('كمّل المصدر والتواريخ بالترتيب لحد النهارده. اكتب زوج أعداد على الأقل لنسبة واحدة، بأعداد صحيحة ومن غير تكرار.',
      'Supply a source, ordered dates up to today and at least one pair of whole counts for a rate. Buyer counts cannot increase along the funnel.'),
    production: t('راجع العمولة وعدد المنشورات لكل جلسة. لازم العدد يبقى صحيح وموجب.', 'Check commission and enter a positive whole number of releases per shoot.'),
    overflow: t('الأعداد أكبر من دقة الحساب. راجع القيم.', 'Counts exceed safe precision. Check the inputs.'),
    zero: t('القياس صفر. مينفعش نقسم عليه أو نستبدله بافتراض.', 'Measured zero. Cannot divide by it or substitute an assumption.'),
    assumption: t('اكتب افتراض موجب. النسبة بحد أقصى ١٠٠٪.', 'Enter a positive assumption. Percentages must be at most 100%.'),
  };
  const title = t('خطة التصوير والنشر', 'Shoot and release plan');
  const summary = editing && saved && previous && (previous.status === 'ready' || previous.status === 'covered') && (
    <div data-testid="release-previous">
      <strong>{t('آخر خطة معتمدة', 'Last accepted plan')} · <bdi>{saved.month}-{String(saved.day).padStart(2, '0')}</bdi></strong>
      {' · '}{t('المتبقي وقت الاعتماد', 'Gap at acceptance')} <bdi>{format(saved.gap)} {saved.mode === 'cash' ? t('ج', 'EGP') : t('صفقات', 'deals')}</bdi>
      {' · '}{labels.releases} {previous.actions.releases} · {labels.shoots} {previous.actions.shoots}
      {previous.status === 'ready' && previous.calendar.missingReleases > 0 &&
        <> · {t('منشورات ملهاش ميعاد', 'Unscheduled releases')} {previous.calendar.missingReleases}</>}
      {!current && <div role="status" data-testid="release-stale">{sameUnits
        ? t('اليوم أو الهدف أو المتبقي اتغيّر. راجع الالتزامات والمواعيد قبل الاعتماد من جديد.', 'Day, goal or gap changed. Check commitments and dates before accepting again.')
        : t('وحدة الهدف اتغيّرت. بدأنا خطة جديدة من غير تحويل القيم القديمة.', 'Goal units changed. Started a fresh plan without converting prior entries.')}</div>}
    </div>
  );
  if (gap === null) return <div data-testid="release-plan" style={block}>
    <strong>{title}</strong>
    {summary}
    {t('حدد هدف الشهر وراجع أي دفعات مش مؤكدة عشان نحسب المتبقي.', 'Set a monthly goal and resolve uncertain receipts to calculate the gap.')}
  </div>;
  return (
    <div data-testid="release-plan" dir={dir} style={{ ...block, direction: dir }}
      onKeyDown={(event) => { if (event.key === 'Escape') cancel(); }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <strong style={{ fontSize: 16 }}>{title} · {t('ريلز صفحة فيسبوك', 'Facebook Page Reels')}</strong>
        <span data-testid={editing ? 'release-preview' : 'release-accepted'}>
          {editing ? t('معاينة', 'Preview') : t('خطة المكتب المعتمدة', 'Accepted office plan')}
        </span>
      </div>
      {summary}
      <div>{t('تقدير للمكتب بس. مفيش ضمان للبيع ولا نشر أو حجز أو مصاريف. الاعتماد بيحفظ الخطة للمكتب.',
        'Office estimate only. No sale is guaranteed. Acceptance saves the office plan. Nothing is posted, booked or spent.')}</div>
      <div>{t('المتبقي من هدف المكتب فوق', 'Office gap above')} · <bdi>{format(gap)} {units}</bdi>
        {' · '}{t('بعد خصم اللي متوقع من مصادر تانية وصفقات شغالة مرة واحدة من غير الفعلي.', 'Subtract distinct commitments expected this month, excluding actuals and overlaps.')}</div>
      {gap > 0 && fields(['pipeline', 'other'])}
      {plan.marketing !== null && <strong>
        {t('نصيب التسويق من المتبقي', 'Marketing share of gap')} · <bdi data-testid="release-marketing">{format(plan.marketing)} {units}</bdi>
        {' · '}<bdi dir="ltr">{format(gap ? plan.marketing / gap * 100 : 0)}%</bdi>
      </strong>}
      {(plan.status !== 'covered' || (gap > 0 && cohort)) && <>
        <div style={block}>
          <strong>{t('افتراضات قابلة للتعديل', 'Editable assumptions')}</strong>
          <span>{worksheet.custom ? t('بنبدأ من إدخال المكتب', 'Starts from office entries') : t('بنبدأ من افتراضات خطة المبيعات', 'Starts from sales plan defaults')}
            {' · '}{t('افترض مشاهدين فريدين مناسبين للعقار، من غير إعادة المشاهدة أو تكرار نفس الشخص بين المنشورات. نسبة التواصل مش نسبة مشاهدة.',
              'Count unique viewers eligible for the property once across releases. Outreach conversion cannot measure viewer conversion.')}</span>
          {fields([...(cash ? ['commission' as const] : []), 'close', 'held', 'qualified', 'viewers'])}
          {fields(['yield', 'capacity', 'lag'])}
          {!locked && !cohort && (!draft.qualified.trim() || !draft.viewers.trim() || !draft.yield.trim()) &&
            <button type="button" style={button} data-testid="release-example" onClick={() => setDraft((values) => ({
              ...values, qualified: values.qualified.trim() ? values.qualified : '2',
              viewers: values.viewers.trim() ? values.viewers : '500', yield: values.yield.trim() ? values.yield : '3',
            }))}>{t('جرّب افتراضات ٢٪ و٥٠٠ و٣ في الخانات الفاضية بس', 'Try 2%, 500 and 3 in empty fields only')}</button>}
        </div>
        <div>
          <div>{t('قياسات المكتب للمقارنة بس · كل القنوات والصيغ · الشهر الحالي بالقاهرة لسه مفتوح · مشترين فريدين من سجلات المبيعات فوق',
            'Comparison only · all office channels and formats · current Cairo month still open · distinct buyers from the sales records above')}</div>
          {(['close', 'held'] as const).map((stage) => {
            const rate = measured[stage];
            return <div key={stage}>{assumptions[stage]} · {rate
              ? <bdi dir="ltr">{rate.advanced} / {rate.reached} = {format(rate.advanced / rate.reached * 100)}%</bdi>
              : t('مفيش دليل كفاية', 'Insufficient evidence')}</div>;
          })}
        </div>
        <div style={row}>
          <button type="button" style={button} data-testid="release-evidence" aria-expanded={Boolean(cohort)} disabled={locked}
            onClick={() => setCohort(cohort ? undefined : blank)}>
            {cohort ? t('امسح القياسات المدخلة', 'Remove entered observations') : t('أضف قياسات لريلز مشابهة من نفس الصفحة', 'Add observations for comparable Reels on this Page')}
          </button>
          {!cohort && <span>{t('مفيش قياس لريلز مشابهة. اكتب افتراضاتك.', 'Comparable Reel rates missing. Enter your assumptions.')}</span>}
        </div>
        {cohort && <>
          <div>{t('قياسات منقولة يدويًا لريلز الصفحة لنفس العقار. احسب كل مشتري مرة واحدة، بالترتيب من المشاهدة المؤهلة لحد الإغلاق. الحجز مش حضور. سيب العدد المجهول فاضي واكتب افتراض للنسبة الناقصة.',
            'Manually transcribed Page Reels for this property. Count each buyer once in order from eligible view to close. Exclude unattended bookings. Leave unknown counts blank and enter assumptions for missing rates.')}</div>
          <div style={{ ...row, alignItems: 'end' }}>
            {(Object.keys(sourceLabels) as (keyof ReelCohort)[]).map((key) => <Field key={key} name={'cohort-' + key}
              kind={key === 'source' ? 'text' : ['start', 'end', 'through'].includes(key) ? 'date' : 'decimal'}
              disabled={locked} label={sourceLabels[key]} value={cohort[key]}
              update={(value) => setCohort((previous) => previous && { ...previous, [key]: value })} />)}
          </div>
          <div><bdi>{cohort.source}</bdi> · {plan.evidence.state === 'mature'
            ? t('اكتملت مدة المتابعة من آخر نشر. بنستخدم القياس المتاح بدل الافتراض.', 'Follow-up after the last release is complete. Available measurements replace assumptions.')
            : t('المتابعة لسه ما كملتش أو البيانات ناقصة. القياسات مش مستخدمة.', 'Follow-up incomplete or data missing. Measurements excluded.')}</div>
          {(['close', 'held', 'qualified', 'viewers'] as const).map((stage) => {
            const rate = plan.evidence.rates[stage];
            const percent = stage !== 'viewers';
            return <div key={stage}>{assumptions[stage]} · {rate
              ? <bdi dir="ltr">{rate.advanced} / {rate.reached} = {format(rate.advanced / rate.reached * (percent ? 100 : 1))}{percent && '%'}</bdi>
              : t('مفيش مقام مؤهل', 'No eligible denominator')}</div>;
          })}
        </>}
      </>}
      {plan.status !== 'ready' && plan.status !== 'covered' ? (
        <div role="status" data-testid="release-blocked">
          {'stage' in plan && <strong>{assumptions[plan.stage]} · </strong>}{messages[plan.status]}
        </div>
      ) : <>
        <div style={{ ...row, justifyContent: 'space-between' }} role="status">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => <div key={key}>
            {labels[key]} · <strong data-testid={'release-result-' + key}>{format(plan.actions[key])}</strong>
          </div>)}
        </div>
        {gap > 0 && <>
          <button type="button" style={button} data-testid="release-math" aria-expanded={math} onClick={() => setMath(!math)}>
            {math ? t('اخفي الحساب', 'Hide calculation') : t('افتح الحساب خطوة بخطوة', 'Show calculation step by step')}
          </button>
          {math && <div data-testid="release-math-detail">
            <div>{t('بنكمل بالقيمة الكاملة وبنقرّب كل عدد مطلوب لفوق في الآخر بس.', 'Carry full precision through the calculation. Round each action up only at the end.')}</div>
            <div>{t('الهدف ناقص الفعلي وخصم الصفقات الجارية والمصادر التانية بحد أدنى صفر', 'Target less actuals, pipeline and other sources, floored at zero')}
              {' · '}<bdi dir="ltr" data-testid="release-allocation-math"
                style={{ direction: 'ltr', unicodeBidi: 'isolate', display: 'inline-block', maxWidth: '100%' }}>
                {format(report.target!)} − {format(worksheet.actual)} − {format(plan.pipeline)} − {format(plan.other)} → {format(plan.marketing!)}
              </bdi>{' '}{units}
            </div>
            {plan.status === 'ready' && Object.entries({
              deals: [plan.marketing!, plan.commission], held: [plan.raw.deals, plan.factors.close],
              qualified: [plan.raw.held, plan.factors.held], viewers: [plan.raw.qualified, plan.factors.qualified],
              releases: [plan.raw.viewers, plan.factors.viewers], shoots: [plan.raw.releases, plan.perShoot],
            }).map(([name, [from, divisor]]) => {
              const key = name as keyof typeof labels;
              return <div key={name}>{labels[key]} · <bdi dir="ltr">{format(from)} ÷ {format(divisor)} ≈ {format(plan.raw[key])} → {format(plan.actions[key])}</bdi></div>;
            })}
          </div>}
        </>}
        {plan.status === 'covered' ? <span>{gap === 0
          ? t('وصلنا الهدف. مش محتاجين تصوير إضافي.', 'Goal met. No additional shoots needed.')
          : t('المصادر التانية مغطية المتبقي حسب الافتراضات.', 'Other commitments cover the gap under these assumptions.')}</span> :
          <div style={block} aria-live="polite" data-testid="release-calendar">
            <strong>{t('أول مواعيد متاحة بالقاهرة', 'Earliest available dates in Cairo')} · <bdi>{month}</bdi></strong>
            <div>{t('من السبت للجمعة. جلسة ومنشور بالكتير في اليوم. ممكن ننشر يوم التصوير. آخر يوم للنشر بعد حجز وقت الإغلاق',
              'Saturday to Friday. At most one shoot and one release per day. Same-day release allowed. Last release day allowing time to close')}
              {' · '}{plan.calendar.deadline < day ? t('فات', 'Passed') : plan.calendar.deadline}</div>
            {plan.calendar.weeks.map((week, index) => <div key={week.start} style={row} data-testid={'release-week-' + index}>
              <strong>{index === 0 ? t('الأسبوع ده', 'This week') : t('أيام', 'Days')} · <bdi dir="ltr">{week.start}–{week.end}</bdi></strong>
              <span>{labels.shoots} · <bdi dir="ltr">{week.shoots.join(', ') || '—'}</bdi></span>
              <span>{labels.releases} · <bdi dir="ltr">{week.releases.join(', ') || '—'}</bdi></span>
            </div>)}
            {plan.calendar.missingReleases > 0 && <strong role="status" data-testid="release-shortfall">
              {t('الوقت أو السعة مش كفاية. العجز', 'Calendar shortfall due to time or capacity')}
              {' · '}{labels.shoots} {plan.calendar.missingShoots} · {labels.releases} {plan.calendar.missingReleases}
            </strong>}
          </div>
        }
      </>}
      {state.trashed && <div role="status" data-testid="release-trashed">
        {t('خطة الشهر في المحذوفات. رجّعها وحدّث الهدف الشهري قبل الاعتماد.', 'Restore this month’s plan from Trash and refresh the monthly target before accepting.')}
      </div>}
      {gap > 0 && state.canAccept && <div style={row}>
        {!editing ? <button type="button" style={button} data-testid="release-revise" onClick={() => setEditing(true)}>
          {t('عدّل الخطة', 'Revise plan')}
        </button> : <>
          {(plan.status === 'ready' || (plan.status === 'covered' && plan.evidence.state !== 'invalid')) &&
            <button type="button" style={button} data-testid="release-accept" disabled={busy} onClick={() => void accept()}>
              {plan.status === 'ready' && plan.calendar.missingReleases
                ? t('اعتمد المواعيد المتاحة بس للمكتب', 'Accept available dates only for the office')
                : t('اعتمد خطة المكتب', 'Accept office plan')}
            </button>}
          <button type="button" style={button} data-testid="release-cancel" disabled={busy} onClick={cancel}>
            {t('إلغاء التعديلات', 'Cancel changes')}
          </button>
        </>}
        {busy && <span role="status" data-testid="release-saving">{t('بحفظ الخطة...', 'Saving plan…')}</span>}
        {status === 'conflict' && <span role="alert" data-testid="release-conflict">
          {t('متحفظتش. حدّث الهدف الشهري وراجع الخطة. لو اتحذفت، اطلب من المسؤول يرجّعها.',
            'Plan not saved. Refresh the monthly target and review again. If the plan was deleted, ask an admin to restore it.')}
        </span>}
        {status === 'failed' && <span role="alert" data-testid="release-failed">
          {t('مقدرتش أتأكد من الحفظ. حدّث الهدف الشهري واتأكد قبل المحاولة تاني.', 'Save unconfirmed. Refresh the monthly target and check before retrying.')}
        </span>}
      </div>}
    </div>
  );
};
