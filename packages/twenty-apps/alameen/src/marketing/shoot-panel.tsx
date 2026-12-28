import { useRef, useState } from 'react';

import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import type { CampaignBoard } from 'src/marketing/contract';
import { channels } from 'src/marketing/release-contract';
import type { Experiment, Proposal, ShootBoard, ShootReply, ShootRequest } from 'src/marketing/shoot-contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 } as const;
const border = '1px solid #94a3b888';
const panel = { ...stack, border, borderRadius: 10, padding: 14 };
const control = { border, color: 'inherit', background: 'transparent', borderRadius: 6, font: 'inherit',
  padding: '6px 10px', minHeight: 42, maxWidth: '100%', boxSizing: 'border-box', minWidth: 0 } as const;
const button = { ...control, cursor: 'pointer' };
const primary = { ...button, background: '#126456', color: 'white' };
const value = (event: unknown) => readSerializedValue(event) ?? '';
type Success = Extract<ShootReply, { ok: true }>;
type Send = (request: ShootRequest) => Promise<Success | null>;

const useFields = (initial: Record<string, string>) => {
  const [form, set] = useState(initial);
  const latest = useRef(form);
  const props = (key: string) => ({
    style: control, 'data-testid': 'shoot-' + key, value: form[key] ?? '',
    onChange: (event: unknown) => {
      latest.current = { ...latest.current, [key]: value(event) };
      set(latest.current);
    },
  });
  const input = (key: string, title: string, type = 'text') =>
    <label style={{ ...stack, flex: '1 1 160px' }}>{title}<input type={type} onInput={props(key).onChange} {...props(key)} /></label>;
  return { input, props, form, latest };
};

const OpenCard = ({ id, title }: { id: string; title: string }) =>
  <button style={button} onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'marketingCampaign', objectRecordId: id })}>{title}</button>;

const Plan = ({ choice, board, send, busy, error }: { error?: string; choice: Proposal; board: CampaignBoard; send: Send; busy: boolean }) => {
  const { t } = useOfficeLanguage();
  const { best, other, id } = choice;
  const bestLabel = choice.bestLabel ?? 'B';
  const { input, props, latest, form } = useFields({
    action: 'recut', owner: board.members[0]?.id ?? '', account: best?.account ?? '', channel: best?.channel ?? 'FACEBOOK_PAGE',
    start: board.today, end: new Date(Date.parse(board.today) + 13 * 86400000).toISOString().slice(0, 10), minimum: '500',
  });
  const submit = () => {
    const f = latest.current;
    if (f.action === 'retire') return send({ id, action: 'retire', reason: f.reason });
    return send({ id, action: 'accept', expected: { listingId: choice.listingId, price: choice.price }, reason: f.reason, hook: f.hook, assigneeId: f.owner,
      method: f.action === 'reuse' ? 'reuse' : 'recut',
      test: { startsOn: f.start, endsOn: f.end, minimum: Number(f.minimum), audience: f.audience,
        channel: channels.find((item) => item === f.channel) ?? 'FACEBOOK_PAGE', account: f.account, format: 'REEL' } });
  };
  return <div style={stack}>
    <div style={stack} data-testid="shoot-evidence">
      <strong><bdi>{choice.name}</bdi> · {choice.price ?? '—'} {t('جنيه', 'EGP')}</strong>
      <span>{t('العمر بالأيام', 'Days listed')} {choice.ageDays ?? '—'} · {t('طلب مش متغطّي في المنطقة', 'Unmet area demand')} {choice.demand ?? '—'} · {t('مشترين سألوا', 'Enquirers')} {choice.questions ?? '—'}</span>
      {!!choice.priceQuestions && <span>{t('أسئلة عن السعر', 'Price questions')} · {choice.priceQuestions} · {t('جرّب تبدأ بسؤال «بكام؟»', 'Try opening with “How much?”')}</span>}
      {choice.campaignId && <OpenCard id={choice.campaignId} title={t('افتح الحملة وراجع نتائج النسختين', 'Open the source campaign and inspect results')} />}
      {best && <span>{choice.startsOn} — {choice.endsOn} · {best.channel} · {best.account} · Reel</span>}
      {[other, best].map((cut, index) => cut && <div key={cut.version}>
        <bdi>{index ? bestLabel : bestLabel === 'B' ? 'A' : 'B'} · {cut.version.slice(0, 8)}</bdi> · {cut.views ?? '—'} {t('مشاهدة', 'views')} · {cut.qualified} {t('مؤهل', 'qualified')} {cut.inferred && t('(فيه ربط تقديري)', '(includes inferred links)')} · {cut.held} {t('معاينة فعلية', 'held')} · {cut.closed} {t('صفقة حالتها مقفولة', 'currently closed deals')}
      </div>)}
      {other && best && <strong>{t('بنرتّب بالمعاينات وبعدين المؤهلين، مش بالمشاهدات. جرّب افتتاحية جديدة على', 'Ranked by held viewings, then qualified conversations. Try a new opening on')} {bestLabel}</strong>}
      <span>{choice.focus === 'held' ? t('ركّز على حجز معاينة. افتح بسؤال المشتري عن المعاينة.', 'Focus on visits. Open with a buyer question about viewing.')
        : choice.focus === 'qualified' ? t('ابدأ بسؤال عن السعر عشان تفرز الطلب.', 'Open with a price question to qualify interest.')
          : t('اجمع محادثات ومعاينات من نسختين على نفس الحساب.', 'Collect conversations and held visits for two cuts on one account.')}</span>
      <span>{choice.uncertain && t('الدليل ناقص. ', 'Limited evidence. ')}{t('النسب تقديرية ومش إثبات للسبب. راجع المصادر من نتائج الحملة. تاريخ الصفقة هو الاتفاق.', 'Attribution is not causation. Inspect campaign results for sources. Deal dates are agreement dates.')}</span>
    </div>
    <div style={row}>
      <label style={stack}>{t('القرار', 'Action')}<select {...props('action')}>
        <option value="recut">{t('مونتاج جديد', 'Recut')}</option><option value="reuse">{t('إعادة استخدام', 'Reuse')}</option><option value="retire">{t('وقف الفكرة', 'Retire')}</option>
      </select></label>
      {input('reason', t('سبب القرار', 'Reason'))}
    </div>
    {form.action !== 'retire' && <>
      <strong>{t('غيّر الافتتاحية بس. ثبّت باقي الريل والجمهور والحساب.', 'Change only the opening. Keep the reel, audience and account fixed.')}</strong>
      <div style={row}>{input('hook', t('الافتتاحية الجديدة', 'New hook'))}{input('audience', t('الجمهور المشترك', 'Matched audience'))}</div>
      <div style={row}>
        {!best && <><label style={stack}>{t('القناة', 'Channel')}<select {...props('channel')}>{channels.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>{input('account', t('الحساب', 'Account'))}</>}
        <label style={stack}>{t('المسؤول', 'Owner')}<select {...props('owner')}>{board.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        {input('start', t('من', 'From'), 'date')}{input('end', t('لحد', 'Through'), 'date')}{input('minimum', t('أقل عدد مؤهل لكل نسخة', 'Minimum eligible per cut'), 'number')}
      </div>
    </>}
    {error ? <strong role="alert" data-testid="shoot-error" style={{ overflowWrap: 'anywhere' }}>{error}</strong>
      : form.action !== 'retire' && <span>{t('هنقارن المحادثات المؤهلة لكل مشاهد مؤهل، بشرط معدل المعاينات الفعلية ما يقلّش.', 'Compare qualified conversations per eligible viewer. Held visits per eligible viewer must not decline.')}</span>}
    <div style={row}>
      <button style={primary} disabled={busy || !form.reason?.trim() || (form.action !== 'retire' && (!choice.price || !form.hook?.trim() || !form.audience?.trim() || !form.account?.trim()))}
        data-testid="shoot-accept" onClick={() => void submit()}>{form.action === 'retire' ? t('وقف من غير مهمة', 'Retire without a task') : t('اعمل مسودة واحدة', 'Create one draft')}</button>
      <button style={button} disabled={busy || !form.reason?.trim()} data-testid="shoot-dismiss" onClick={() => void send({ id, action: 'dismiss', reason: latest.current.reason })}>{t('ارفض من غير مهمة', 'Dismiss without a task')}</button>
    </div>
  </div>;
};

const englishReason: Record<string, string> = {
  'استنى لحد ما فترة المتابعة تخلص.': 'Wait for the observation window to close.',
  'راجع فترة المتابعة المتفق عليها.': 'Check the agreed observation window.',
  'سجّل مصدر وعدد المشاهدين المؤهلين لكل نسخة. المشاهدات مش عدد أشخاص.': 'Provide a source and a unique eligible audience count for each cut. Views may include repeat visits.',
  'راجع النسختين والجمهور ونوع المحتوى والحساب والقناة.': 'Check the cuts, audience, format, account and channel.',
  'أكّد تطابق الجمهور وتغيير الافتتاحية بس واربط التأهيل بالعرض مباشرة.': 'Confirm a matched audience, distinct edits and only a hook change. Link qualifications to this listing.',
  'كمّل مصادر النتائج والمحادثات والمعاينات للنسختين.': 'Complete the source records for both cuts, conversations and held visits.',
  'راجع عدد المؤهلين والحد الأدنى لكل نسخة.': 'Check the eligible viewer counts and minimum per cut.',
  'المعاينات الفعلية لكل مشاهد مؤهل قلت.': 'Held visits per eligible viewer declined.',
  'نفس معدل المحادثات المؤهلة للنسختين.': 'Both cuts had the same qualified conversation rate.',
  'معدل المحادثات المؤهلة زاد من غير تراجع في معدل المعاينات. ده مش إثبات للسبب.': 'The qualified rate improved and the viewing rate held up. This does not establish causation.',
  'معدل المحادثات المؤهلة قل.': 'The qualified conversation rate declined.',
};

const ReplayPanel = ({ item, send, busy }: { item: Experiment; send: Send; busy: boolean }) => {
  const { t } = useOfficeLanguage();
  const [reply, set] = useState<Success>();
  const previous = item.history[item.history.length - 1]?.evidence;
  const { input, props, latest } = useFields(previous ? {
    source: previous.source, control: previous.controlVersion, variant: previous.variantVersion,
    a: String(previous.controlEligible), b: String(previous.variantEligible), matched: previous.matched ? 'yes' : '',
  } : {});
  const { test, history } = item;
  const replay = async (action: 'record' | 'replay') => {
    const f = latest.current;
    const result = await send({ action, id: item.id, revision: history.length, next: f.next, reviewed: reply?.reviewed,
      evidence: f.source ? { source: f.source, controlVersion: f.control, variantVersion: f.variant,
        controlEligible: Number(f.a), variantEligible: Number(f.b), matched: f.matched === 'yes' } : undefined });
    if (result) set(result);
  };
  const outcome = reply?.outcome ?? history[history.length - 1]?.outcome;
  return <div style={panel}>
    <strong><bdi>{item.name}</bdi> · <bdi>{item.hook}</bdi></strong>
    <span>{item.method === 'reuse' ? t('إعادة استخدام', 'Reuse') : t('مونتاج جديد', 'Recut')} · {item.sourceCut?.version.slice(0, 8)}</span>
    {item.sourceId && <OpenCard id={item.sourceId} title={t('الحملة الأصلية', 'Source campaign')} />}
    <OpenCard id={item.cardId} title={t('افتح مسودة التجربة', 'Open experiment card')} />
    <span><bdi>{item.reason}</bdi> · {test.audience} · {test.channel} · {test.account} · Reel · {test.startsOn} — {test.endsOn} · ≥ {test.minimum}</span>
    <button style={button} disabled={busy} data-testid="shoot-replay" onClick={() => void replay('replay')}>{t('راجع نتيجة التجربة', 'Replay results')}</button>
    {outcome && <div data-testid="shoot-verdict" role="status">
      <strong>{outcome.verdict === 'improve' ? t('تحسّن', 'Improve') : outcome.verdict === 'stop' ? t('وقّف', 'Stop') : t('غير حاسمة', 'Inconclusive')}</strong> · {t(outcome.reason, englishReason[outcome.reason] ?? outcome.reason)}
      {[outcome.controlRate, outcome.variantRate].map((rate, i) => rate !== undefined && <div key={i}>{i ? 'B' : 'A'} · <bdi>{i ? outcome.variant?.qualified : outcome.control?.qualified}/{i ? outcome.variantEligible : outcome.controlEligible} ({(rate * 100).toFixed(2)}%)</bdi> · {t('معاينات', 'Held')} <bdi>{i ? outcome.variant?.held : outcome.control?.held}/{i ? outcome.variantEligible : outcome.controlEligible}</bdi></div>)}
    </div>}
    {reply && <>
      {!!reply.versions?.length && <>
        <div style={row}>{['control', 'variant'].map((key, index) => <label style={stack} key={key}>{index ? t('الافتتاحية الجديدة', 'New opening') : t('الأصل', 'Control')}
          <select {...props(key)}><option value="">—</option>{reply.versions?.map((v) => <option value={v.version} key={v.version}>{v.label}</option>)}</select></label>)}</div>
        <div style={row}>{input('source', t('مصدر عدد الأشخاص المؤهلين، مش المشاهدات', 'Unique eligible audience source, excluding repeat views'))}{input('a', t('مؤهلين الأصل', 'Control eligible'), 'number')}{input('b', t('مؤهلين التعديل', 'Variant eligible'), 'number')}</div>
        <label>{t('نفس الجمهور والتغيير في الافتتاحية بس؟', 'Matched audiences and only the hook changed?')} <select {...props('matched')}><option value="">—</option><option value="yes">{t('متأكد', 'Confirmed')}</option></select></label>
      </>}
      <div style={row}>{input('next', t('هنعمل إيه وليه؟', 'Next decision and why'))}
        <button style={button} disabled={busy} data-testid="shoot-record" onClick={() => void replay('record')}>{t('سجّل القرار', 'Record decision')}</button></div>
    </>}
    {history.map((step) => <span key={step.at}>{step.at.slice(0, 10)} · {step.next}</span>)}
  </div>;
};

export const ShootPanel = ({ board, refresh }: { board: CampaignBoard; refresh: () => void }) => {
  const { t } = useOfficeLanguage();
  const [data, set] = useState<ShootBoard>();
  const [selection, choose] = useState('');
  const [error, fail] = useState<{ id?: string; message: string }>();
  const [busy, lock] = useState(false);
  const send: Send = async (request) => {
    lock(true);
    fail(undefined);
    let message = t('راجع المدخلات والسعر والتوافر، وافتح الاقتراح من جديد.', 'Check inputs, price and availability. Reopen the suggestion.');
    try {
      const result = await callRoute<ShootReply>('/marketing-campaigns', request);
      if (result.ok) {
        set(result.board);
        if (request.action === 'accept') refresh();
        return result;
      }
      if (result.stale === 'price') message = t('السعر اتغيّر. افتح الاقتراح من جديد.', 'Price changed. Reopen the suggestion.');
      if (result.stale === 'unavailable') message = t('العرض مش متاح. اختار عرض تاني.', 'Listing unavailable. Choose another listing.');
    } catch { /* Preserve the manual form on a connection failure. */ }
    finally { lock(false); }
    const id = request.action === 'accept' || request.action === 'retire' || request.action === 'dismiss' ? request.id : undefined;
    fail({ id: data?.proposals.some((item) => item.id === id) ? id : undefined, message });
    return null;
  };
  const choice = data?.proposals.find((p) => p.listingId === selection) ?? data?.proposals[0];
  return <div style={panel}>
    <button style={button} data-testid="shoot-open" aria-expanded={!!data} disabled={busy}
      onClick={() => { fail(undefined); if (data) set(undefined); else void send({ action: 'suggest' }); }}>{t('نصوّر إيه بعد كده؟', 'What should we shoot next?')}</button>
    {busy && <span role="status">{t('براجع الأدلة…', 'Checking evidence…')}</span>}
    {error && !error.id && <span role="alert" data-testid="shoot-error">{error.message}</span>}
    {data && <>
      <strong>{t('باقي الهدف', 'Goal gap')} {data.goal.gap ?? '—'} {data.goal.mode === 'cash' ? t('جنيه', 'EGP') : t('صفقة', 'deals')} · {t('نصيب التسويق', 'Marketing share')} {data.goal.marketing ?? '—'} · {t('تصويرات', 'Shoots')} {data.goal.shoots ?? '—'}</strong>
      {data.goal.required && <span>{t('حسب خطة النشر', 'Release plan')} · {data.goal.required.deals} {t('صفقة', 'deals')} · {data.goal.required.held} {t('معاينة', 'visits')} · {data.goal.required.qualified} {t('محادثة مؤهلة', 'qualified conversations')} · {data.goal.required.releases} {t('منشورات', 'releases')}</span>}
      <span>{t('ترتيب بقواعد ثابتة من غير ذكاء اصطناعي. اختار يدوي لو حابب.', 'Rules only. AI is offline. Choose manually at any time.')}</span>
      {choice ? <>
        <label>{t('الأولوية أو اختيار يدوي', 'Priority or manual choice')} <select style={control} data-testid="shoot-listing" value={choice.listingId} disabled={busy} onChange={(event) => { fail(undefined); choose(value(event)); }}>
          {data.proposals.map((item) => <option key={item.id} value={item.listingId}>{item.name}</option>)}
        </select></label>
        <Plan key={choice.id} choice={choice} error={error?.id === choice.id ? error.message : undefined} board={board} busy={busy} send={send} />
      </> : <span>{t('مفيش تصوير إضافي مقترح.', 'No additional shoot suggested.')}</span>}
      {data.pending.map((item) => <button key={item.id} style={button} disabled={busy} onClick={() => void send(item)}>
        {t('المسودة ما اكتملتش. أعد المحاولة', 'Draft incomplete. Retry')} · {item.name} · {item.price}
      </button>)}
      {data.experiments.map((item) => <ReplayPanel key={item.id} item={item} send={send} busy={busy} />)}
    </>}
  </div>;
};
