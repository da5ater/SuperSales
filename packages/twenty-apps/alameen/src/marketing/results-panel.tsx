import { useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import {
  type Cut, type Gap, type Metrics, type Path, type Period, type Results, type ResultsReply, type ResultsRequest,
  type Step, steps, summarize,
} from 'src/marketing/results-contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, overflowWrap: 'anywhere' } as const;
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const border = '1px solid #94a3b888';
const panel = { ...stack, padding: 12, border, borderRadius: 10 };
const control = {
  background: 'transparent', color: 'inherit', font: 'inherit', boxSizing: 'border-box',
  border, borderRadius: 6, padding: '6px 10px', minHeight: 40, minWidth: 0, maxWidth: '100%',
} as const;
const button = { ...control, cursor: 'pointer' };
const primary = { ...button, background: '#126456', color: '#fff' };
const date = (at: string) => new Date(at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false });
const inputValue = (event: unknown) => readSerializedValue(event) ?? '';

const cairoDay = (at: string) => new Date(at).toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });

const Post = ({ post, report, busy, editing, edit, save, needsRefresh }: {
  report: Results;
  needsRefresh: boolean;
  editing: boolean; edit: (show: boolean) => void;
  post: Cut['posts'][number]; busy: boolean; save: (metrics: Metrics | null) => Promise<boolean>;
}) => {
  const { t, locale } = useOfficeLanguage();
  const { receipt, observation } = post;
  const blocked = report.startsOn > cairoDay(report.updatedAt)
    ? t('الفترة لسه مبدأتش. حدّث النتائج لما تبدأ.', 'Refresh results when the period starts.')
    : cairoDay(receipt.acceptedAt) > report.endsOn
      ? t('المنشور اتنشر بعد نهاية الفترة. اختار فترة لاحقة.', 'This post was published after the period ended. Choose a later period.')
      : Date.parse(receipt.acceptedAt) > Date.parse(report.updatedAt)
        ? t('حدّث النتائج بعد وقت النشر.', 'Refresh results after the publication time.')
        : '';
  const metrics = observation?.metrics;
  const keys = ['views', 'watchSeconds', 'retention', 'engagements'] as const;
  const labels = {
    views: t('المشاهدات', 'Views'), watchSeconds: t('وقت المشاهدة بالثواني', 'Watch seconds'),
    retention: t('الاحتفاظ بالمشاهدين %', 'Retention %'), engagements: t('التفاعلات', 'Engagements'),
    source: t('مصدر الأرقام', 'Source'),
  };
  const initial = () => ({
    source: metrics?.source ?? '', views: String(metrics?.views ?? ''), watchSeconds: String(metrics?.watchSeconds ?? ''),
    retention: String(metrics?.retention ?? ''), engagements: String(metrics?.engagements ?? ''),
  });
  const [draft, change] = useState(initial);
  const latest = useRef(draft);
  const id = 'cut-' + receipt.version;
  const submit = async (value: Metrics | null) => {
    if (await save(value)) edit(false);
  };
  const values = () => {
    const current = latest.current;
    const fields: Metrics = { source: current.source.trim() };
    for (const key of keys) if (current[key] !== '') fields[key] = Number(current[key]);
    return fields;
  };
  const valid = draft.source.trim() && keys.some((key) => draft[key] !== '') && keys.every((key) =>
    !draft[key] || (Number(draft[key]) >= 0 && (key === 'retention' ? Number(draft[key]) <= 100 : Number.isSafeInteger(Number(draft[key])))));
  return <div style={stack} onKeyDown={(event) => {
    if (editing && event.key === 'Escape' && !busy) { event.stopPropagation(); edit(false); }
  }}>
    <span><bdi>{receipt.channel} · {receipt.account}</bdi> · {receipt.publisher === 'postiz-test' ? t('محاكاة', 'Simulation') : t('يدوي', 'Manual')}
      {' · '}<bdi>{date(receipt.acceptedAt)}</bdi> · <bdi>{receipt.id}</bdi></span>
    <span>{observation
      ? <>{t('مصدر يدوي', 'Manual source')} · <bdi>{observation.metrics.source}</bdi> · {t('آخر تحديث', 'Updated')} <bdi>{date(observation.updatedAt)}</bdi></>
      : t('أرقام المنصة للفترة دي مش متاحة', 'Missing platform data for this period')}</span>
    <div style={row}>
      {keys.map((key) => <span key={key} data-testid={id + '-' + key}>{labels[key]} · <strong>
        {metrics?.[key]?.toLocaleString(locale) ?? t('غير متاح', 'Missing')}</strong></span>)}
      {blocked || (!editing && <button type="button" style={button} data-testid={id + '-edit'} disabled={busy}
        onClick={() => { latest.current = initial(); change(latest.current); edit(true); }}>{t('سجّل أرقام الفترة', 'Enter period metrics')}</button>)}
    </div>
    {editing && (needsRefresh
      ? <span role="alert">{t('الحملة اتغيّرت. حدّث النتائج فوق وراجع الأرقام المحفوظة قبل ما تحاول تاني.',
        'The campaign changed. Refresh results above and check the saved metrics before trying again.')}</span>
      : <span>{t('سيب الرقم اللي مش متاح فاضي. الصفر معناه إنك قسته.', 'Leave missing measures blank. Zero is a measured value.')}</span>)}
    {editing && <div style={row}>
      {(['source', ...keys] as const).map((key) => {
        const update = (event: unknown) => {
          const value = inputValue(event);
          latest.current = { ...latest.current, [key]: value };
          change(latest.current);
        };
        return <label key={key} style={{ ...stack, flex: '1 1 135px' }}>{labels[key]}
          <input style={control} dir="auto" data-testid={'metrics-' + key} type={key === 'source' ? 'text' : 'number'}
            maxLength={160} min={0} max={key === 'retention' ? 100 : undefined} step={key === 'retention' ? 'any' : 1}
            value={draft[key]} disabled={busy} onInput={update} onChange={update} />
        </label>;
      })}
      <button type="button" style={primary} data-testid="metrics-save" disabled={!valid || busy || needsRefresh}
        onClick={() => void submit(values())}>{t('احفظ الأرقام', 'Save metrics')}</button>
      <button type="button" style={button} disabled={busy} onClick={() => edit(false)}>{t('إلغاء', 'Cancel')}</button>
      {metrics && <button type="button" style={button} data-testid="metrics-remove" disabled={busy || needsRefresh}
        onClick={() => void submit(null)}>{t('احذف مصدر الفترة', 'Remove period source')}</button>}
    </div>}
  </div>;
};

const Summary = ({ id, paths, gaps, report }: { id: string; paths: Path[]; gaps: Gap[]; report: Results }) => {
  const { t, locale } = useOfficeLanguage();
  const [selected, select] = useState<Step>();
  const labels = {
    enquiries: t('مستفسرين مختلفين', 'Unique enquirers'), replies: t('اترد عليهم', 'Replied to'),
    qualified: t('مؤهلين', 'Qualified buyers'), held: t('معاينات اتعملت', 'Held viewings'),
    closed: t('صفقات مقفولة', 'Closed deals'), commission: t('عمولة محصّلة بالجنيه', 'Collected EGP'),
  };
  const missing = (step: Step) => gaps.filter((gap) => steps.indexOf(gap.step) <= steps.indexOf(step));
  const display = (step: Step, value: number, eligible: number) => {
    if (value) return value.toLocaleString(locale);
    if (missing(step).length || report.unknown || !eligible) return t('غير متاح', 'Missing');
    return report.immature ? t('الفترة لسه مفتوحة', 'Immature') : '0';
  };
  const details = selected && summarize(paths, selected);
  const direct = details?.rows.filter((row) => row.direct).length ?? 0;
  return <div style={stack}>
    <div style={row}>
      {steps.map((step) => {
        const { value, denominator } = summarize(paths, step);
        const incomplete = missing(step).length || report.unknown;
        return <button type="button" key={step} data-testid={id + '-' + step} aria-expanded={selected === step}
          style={{ ...(selected === step ? primary : button), ...stack, gap: 2, flex: '1 1 130px' }}
          onClick={() => select(selected === step ? undefined : step)}>
          {labels[step]}<strong style={{ fontSize: 17 }}>{display(step, value, denominator.length)}</strong>
          {!!incomplete && <small>{t('دليل ناقص', 'Partial evidence')}</small>}
        </button>;
      })}
    </div>
    {selected && details && <div style={panel} data-testid={id + '-records'}>
      <strong>{labels[selected]} · {display(selected, details.value, details.denominator.length)} {t('من', 'of')} {details.denominator.length}
        {' '}{labels[steps[Math.max(0, steps.indexOf(selected) - 1)]]}</strong>
      <span>{t('سجلات مباشرة', 'Direct records')} {direct} · {t('مساعدة', 'Assisted')} {details.rows.length - direct}
        {' · '}{t('غير معروفة أو مستبعدة', 'Unknown or excluded')} {report.unknown + missing(selected).length}</span>
      {['qualified', 'closed', 'commission'].includes(selected) && <span>
        {t('الربط هنا مستنتج من سجل العميل والتواريخ، مش من رقم منشور على السجل.',
          'This link is inferred from buyer history and dates. The record has no post ID.')}
      </span>}
      {missing(selected).map((gap, index) => <span key={index}>{t('دليل ناقص أو خارج الفترة', 'Missing or outside period')}
        {' · '}{labels[gap.step]} · <bdi>{gap.id}</bdi></span>)}
      {details.rows.map(({ path, record, direct }) => {
        const person = record.entity === 'person';
        const recordId = person ? path.buyerId : record.id;
        return <div key={recordId} style={row}>
          <a data-testid={'cut-record-' + recordId} href={'/object/' + record.entity + '/' + recordId} target="_blank" rel="noopener noreferrer">
            <bdi>{path.name || path.buyerId}</bdi> · <bdi>{record.id}</bdi> ↗
          </a>
          <bdi>{date(record.at)}</bdi>
          {record.amount !== undefined && <strong>{(record.amount / 1e6).toLocaleString(locale)}</strong>}
          <span>{direct ? t('مباشر', 'Direct') : t('مساعد', 'Assisted')} · <bdi>{path.conversationId}</bdi> · <bdi>{path.postId}</bdi></span>
        </div>;
      })}
      {selected !== 'enquiries' && <div style={row}>
        <strong>{t('السجلات المؤهلة', 'Eligible records')}</strong>
        {details.denominator.map(({ path, record }) => {
          const target = record.entity === 'person' ? path.buyerId : record.id;
          return <a key={target} href={'/object/' + record.entity + '/' + target} target="_blank" rel="noopener noreferrer">
            <bdi>{path.name || target}</bdi> · <bdi>{record.id}</bdi> ↗
          </a>;
        })}
      </div>}
    </div>}
  </div>;
};

export const CutResults = ({ campaignId, onChange }: { campaignId: string; onChange: () => void }) => {
  const { t, dir } = useOfficeLanguage();
  const [open, show] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [report, setReport] = useState<Results>();
  const [period, setPeriod] = useState<Period>({ startsOn: '', endsOn: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = !!editing || busy;
  const pending = useRef(false);
  const load = async (request: ResultsRequest) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError('');
    const result = await callRoute<ResultsReply>('/marketing-releases', request).catch((error: unknown) =>
      error instanceof Error && ['401', '403'].includes(error.message) ? { ok: false, reason: 'forbidden' } as const : null);
    pending.current = false;
    setBusy(false);
    if (!result?.ok) {
      if (request.action === 'metrics' && result?.reason === 'conflict') {
        setNeedsRefresh(true);
        return false;
      }
      if (needsRefresh && result?.reason !== 'forbidden' && result?.reason !== 'unavailable') {
        setError(t('مقدرناش نحدّث النتائج. حاول تاني.', 'Could not refresh results. Try again.'));
        return false;
      }
      if (request.action === 'metrics' && (!result || result.reason === 'failed' || result.reason === 'invalid')) {
        setError(result?.reason === 'invalid'
          ? t('راجع المصدر والأرقام وحاول تاني.', 'Check the source and metrics, then try again.')
          : t('مقدرناش نتأكد من الحفظ. حاول تاني.', 'Could not confirm the save. Try again.'));
        return false;
      }
      setError(result?.reason === 'forbidden' ? t('حسابك مش مسموح له يشوف النتائج.', 'Results unavailable for this account.')
        : t('راجع الفترة وحدّث النتائج قبل ما تكمّل.', 'Check the dates and refresh the report.'));
      setEditing(undefined);
      setNeedsRefresh(false);
      setReport(undefined);
      return false;
    }
    const { startsOn, endsOn } = result.results;
    setNeedsRefresh(false);
    if (editing && !result.results.cuts.some((cut) => cut.posts.some((post) => post.receipt.version === editing))) {
      setEditing(undefined);
      setError(t('المنشور ده مبقاش متاح.', 'This post is no longer available.'));
    }
    setPeriod({ startsOn, endsOn });
    setReport(result.results);
    if (request.action === 'metrics') onChange();
    return true;
  };
  const cuts = report?.cuts ?? [];
  return <div dir={dir} style={stack}>
    <div style={row}>
      <button type="button" style={button} data-testid={'cut-results-' + campaignId} disabled={locked} aria-expanded={open}
        onClick={() => {
          show(!open);
          if (!open) void load({ action: 'results', campaignId });
          else setReport(undefined);
        }}>{open ? t('اقفل النتائج', 'Hide results') : t('قارن نتائج النسخ', 'Compare cuts')}</button>
      {busy && <span role="status">{t('براجع الأدلة…', 'Checking evidence…')}</span>}
    </div>
    {open && <div style={panel}>
      <div style={row}>
        {(['startsOn', 'endsOn'] as const).map((key) => {
          const update = (event: unknown) => {
            const value = inputValue(event);
            setPeriod((current) => ({ ...current, [key]: value }));
          };
          return <label key={key} style={stack}>{key === 'startsOn' ? t('من', 'From') : t('لحد', 'Through')}
            <input style={control} dir="ltr" type="date" data-testid={'cuts-' + key} value={period[key]}
              disabled={locked} onInput={update} onChange={update} />
          </label>;
        })}
        <button type="button" style={button} disabled={busy || (!!editing && !needsRefresh)} data-testid="cuts-refresh"
          onClick={() => void load({ action: 'results', campaignId, ...period })}>{t('حدّث النتائج', 'Refresh results')}</button>
      </div>
      {error && <span role="alert">{error}</span>}
      {report && period.startsOn === report.startsOn && period.endsOn === report.endsOn && <>
        <strong><bdi>{report.startsOn} / {report.endsOn}</bdi> · {t('بتوقيت القاهرة', 'Cairo time')} · {t('آخر مراجعة', 'Checked')} <bdi>{date(report.updatedAt)}</bdi></strong>
        {report.immature && <strong>{t('الفترة لسه مفتوحة. الأرقام مؤقتة.', 'The window is still open. Results are provisional.')}</strong>}
        <a href={'/object/listing/' + report.listingId} target="_blank" rel="noopener noreferrer">
          {t('افتح العرض', 'Open listing')} ↗
        </a>
        <span>{t('بنحسب المشتري مرة واحدة. الأولوية لأبعد مرحلة موثّقة ثم أول استفسار. المعاينة المرتبطة مباشرة، والربط المستنتج مساعد. الارتباط مش دليل على السببية.',
          'Each buyer counts once. The furthest verified step wins, then the first enquiry. Linked visits are direct. Inferred links are assisted. Attribution cannot establish causation.')}</span>
        <span>{t('المشاهدات لكل منشور، مش عدد أشخاص. الحضور بتاريخ تسجيله أو الموعد المكتمل لو مفيش سجل. الصفقات المقفولة بتاريخ الاتفاق، تاريخ الإقفال غير معروف.',
          'Views are per post, not unique people. Attendance uses the recorded completion or, without a journal, the completed appointment date. Closed deals use agreement dates. Close dates are unknown.')}</span>
        {!!report.unknown && <strong role="status">{t('مصادر مش مؤكدة', 'Unverified sources')} · {report.unknown}</strong>}
        {!cuts.length && <span>{t('مفيش ريل بنشر مؤكّد.', 'No confirmed reel.')}</span>}
        {cuts.length > 0 && <>
          <strong>{t('إجمالي من غير تكرار', 'Deduplicated total')}</strong>
          <Summary id="cuts-total" paths={cuts.flatMap((cut) => cut.paths).sort((a, b) => Number(a.credit === 'assisted') - Number(b.credit === 'assisted'))}
            gaps={cuts.flatMap((cut) => cut.gaps)} report={report} />
        </>}
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' }}>
        {cuts.map(({ cutId, subtitle, posts, paths, gaps }, index) => {
          const id = 'cut-' + posts[0].receipt.version;
          return <div key={cutId} style={panel} data-testid={id}>
            <strong>{t('النسخة', 'Cut')} {index + 1} · <bdi>{subtitle || cutId}</bdi></strong>
            {posts.map((post) => <Post key={post.receipt.version + report.startsOn + report.endsOn} post={post} report={report}
              editing={editing === post.receipt.version} needsRefresh={needsRefresh}
              edit={(show) => { setNeedsRefresh(false); setEditing(show ? post.receipt.version : undefined); }}
              busy={busy || (!!editing && editing !== post.receipt.version)}
              save={(metrics) => load({ action: 'metrics', campaignId, version: post.receipt.version, revision: report.revision,
                startsOn: report.startsOn, endsOn: report.endsOn, metrics })} />)}
            <Summary id={id} paths={paths} gaps={gaps} report={report} />
          </div>;
        })}
        </div>
      </>}
    </div>}
  </div>;
};
