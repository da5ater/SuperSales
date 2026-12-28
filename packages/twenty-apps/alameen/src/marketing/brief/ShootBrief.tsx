import { useEffect, useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import {
  type Brief, type BriefReply, type BriefRequest, type Draft, editText, fields, focuses,
  hooks, regenerate, toggleSuggestions, validDraft,
} from 'src/marketing/brief/draft';
import { prompts } from 'src/vivia/answer';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const field = {
  border: '1px solid #94a3b888', borderRadius: 6, font: 'inherit', background: 'transparent',
  color: 'inherit', minHeight: 40, padding: '5px 10px', minWidth: 0, maxWidth: '100%',
} as const;
const button = { ...field, cursor: 'pointer' };
type Failure = Extract<BriefReply, { ok: false }>['reason'];

export const ShootBrief = ({ campaignId, listingId, locked, onSaved, setDirty }: {
  campaignId: string; listingId: string; locked: boolean; onSaved: () => void;
  setDirty: (dirty: boolean) => void;
}) => {
  const { t, locale } = useOfficeLanguage();
  const [brief, render] = useState<Brief | null>(null);
  const active = useRef<Brief | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [source, showSource] = useState(false);
  const [terms, showTerms] = useState(false);
  const pending = useRef(false);
  useEffect(() => () => { pending.current = false; }, []);
  const setBrief = (next: Brief | null) => {
    active.current = next;
    render(next);
  };
  const change = (update: (draft: Draft) => Draft) => {
    if (!active.current || pending.current) return;
    setDirty(true);
    setBrief({ ...active.current, draft: update(active.current.draft) });
    setSaved(false);
  };
  const send = async (request: BriefRequest, update?: (draft: Draft) => Draft) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const result = await callRoute<BriefReply>('/shoot-brief', request).catch(() => null);
    if (!pending.current) return;
    pending.current = false;
    setBusy(false);
    setSaved(false);
    if (!result?.ok) {
      setError(result?.reason ?? 'failed');
      if (result?.reason === 'forbidden' || result?.reason === 'unavailable') {
        setDirty(false);
        setBrief(null);
      }
      return;
    }
    const current = active.current;
    if (update && current) {
      if (current.revision !== result.revision || current.evidenceKey !== result.evidenceKey) {
        setError('conflict');
        return;
      }
      const draft = update(current.draft);
      if (draft !== current.draft) setDirty(true);
      setBrief({ ...result, draft });
    } else {
      setDirty(false);
      setBrief(result);
    }
    setError(null);
    if (request.action === 'save') {
      setSaved(true);
      onSaved();
    }
  };
  const read = () => void send({ action: 'read', campaignId, listingId });
  const withCurrentSource = (update: (draft: Draft) => Draft) =>
    void send({ action: 'read', campaignId, listingId }, update);
  const reveal = (visible: boolean, show: (value: boolean) => void) => {
    if (visible) show(false);
    else withCurrentSource((draft) => {
      show(true);
      return draft;
    });
  };
  const disabled = locked || busy;
  const stale = error !== null;
  const messages = {
    conflict: t('الخطة أو بيانات العرض اتغيّرت. راجع آخر نسخة قبل الحفظ.', 'Brief or listing changed. Reload before saving.'),
    unavailable: t('العرض مش متاح', 'Listing unavailable'),
    forbidden: t('مش مسموح لك تفتح الخطة', 'Access denied'),
    invalid: t('راجع نص الخطة', 'Check the brief'),
    failed: t('مقدرناش نأكد النتيجة. جرّب تاني.', 'Could not confirm the result. Try again.'),
  };
  const alert = error && <span role="alert" data-testid="shoot-error">{messages[error]}</span>;
  const close = () => {
    if (pending.current) return;
    setDirty(false);
    setBrief(null);
    showTerms(false);
    showSource(false);
    setError(null);
  };
  const opener = <button type="button" style={button} disabled={disabled} data-testid={`shoot-brief-${campaignId}`}
    aria-expanded={!!brief} onClick={brief ? close : read}>
    {brief ? t('اقفل خطة التصوير من غير حفظ', 'Close brief without saving')
      : busy ? t('بفتح الخطة…', 'Opening…') : t('خطة التصوير', 'Shoot brief')}
  </button>;
  if (!brief) return <>{opener}{alert}</>;

  const { draft, evidence } = brief;
  const { price, confirmedAt, asked } = evidence;
  const topicShots = {
    gas: 'راجع مكان عداد الغاز قبل ما تصوّره وغطّي أرقامه',
    terms: 'سجّل سؤال عن طريقة الدفع من غير وعود',
    floor: 'صوّر الطلوع من المدخل لحد الباب',
    rooms: 'صوّر توزيع الأوض في لقطة واحدة',
    size: 'بيّن المساحة بلقطة واسعة',
  };
  const labels = {
    hook1: t('افتتاحية ١', 'Opening 1'), hook2: t('افتتاحية ٢', 'Opening 2'), hook3: t('افتتاحية ٣', 'Opening 3'),
    script: t('نص قصير بصوت محمد', 'Short script in Mohamed’s voice'), page: t('بوست صفحة فيسبوك', 'Facebook Page copy'),
    reel: t('وصف الريل', 'Reel caption'), cover: t('فكرة الغلاف', 'Cover idea'), questions: t('أسئلة متوقعة', 'Likely questions'),
  };
  const shots = [
    t('المدخل من غير عناوين', 'Entrance without addresses'), t('جولة متصلة بالموبايل بالطول', 'Continuous vertical walkthrough'),
    t('تفصيلة بتجاوب على سؤال', 'Detail addressing a question') + (asked.length ? ' · ' + asked.map((topic) => topicShots[topic]).join(' · ') : ''),
    t('لقطة غلاف من تصويرنا من غير علامة مائية', 'Original cover shot without a watermark'),
  ];
  return <>{opener}<div className="restore-disclosure-focus" onKeyDown={(event) => { if (event.key === 'Escape') close(); }} style={{ ...stack, flexBasis: '100%', paddingBlock: 8 }}>
    <div style={row}>
      <strong>{t('خطة التصوير', 'Shoot brief')}</strong>
      <span data-testid="shoot-revision">{t('نسخة الخطة', 'Brief revision')} {brief.revision}</span>
      <span>{t('مسوّدة داخلية بس. مفيش نشر أو إرسال.', 'Private draft only. Nothing is sent or published.')}</span>
    </div>
    {!stale && <div style={row}>
      <button type="button" style={button} data-testid="shoot-price" aria-expanded={source} disabled={disabled} onClick={() => reveal(source, showSource)}>
        {t('مصدر السعر', 'Price source')} · {price ?? t('أكد السعر المطلوب', 'Confirm asking price')}
      </button>
      {source && <a href={`/object/listing/${listingId}`} target="_blank" rel="noopener noreferrer" data-testid="shoot-listing">
        {t('السعر المطلوب في العرض', 'Asking price on the listing')}
        {confirmedAt && t(' · آخر تأكيد ', ' · Confirmed ') + new Date(confirmedAt).toLocaleDateString(locale, { timeZone: 'Africa/Cairo' })}
      </a>}
      <button type="button" style={button} data-testid="shoot-terms" disabled={disabled} onClick={() => reveal(terms, showTerms)}>{t('ينفع تقسيط؟', 'Are installments available?')}</button>
      {terms && <span data-testid="shoot-terms-answer">{evidence.terms
        ? <a href={`/object/listingQuestion/${evidence.terms.id}`} target="_blank" rel="noopener noreferrer">
          {t('مصدر الإجابة المعتمدة · ', 'Approved answer source · ')}{evidence.terms.answer}
        </a>
        : t('محتاج تأكيد من المالك · هل التقسيط على خمس سنين متاح؟', 'Confirm with the owner whether five-year installments are available.')}</span>}
    </div>}
    {!stale && asked.length > 0 && <span>{t('أسئلة المشترين على العرض', 'Questions on this listing')} · {asked.map((topic) => topic === 'terms' ? 'طريقة الدفع إيه؟' : prompts[topic]).join(' ')}</span>}
    <div style={row}>{shots.map((shot, index) => (
      <button key={index} type="button" style={button} aria-pressed={draft.shots[index]} disabled={disabled} data-testid={`shoot-shot-${index}`}
        onClick={() => change((d) => ({ ...d, shots: d.shots.map((done, i) => i === index ? !done : done) }))}>
        {draft.shots[index] ? t('✓ اتصوّرت · ', 'Done · ') : t('لسه · ', 'Pending · ')}{shot}
      </button>
    ))}</div>
    <div style={row}>
      <label style={stack}>{t('اسمع تسجيلك واختار النقطة من غير ما ترفعه', 'Listen privately and choose the focus without uploading')}
        <select style={field} value={draft.focus} disabled={disabled} data-testid="shoot-focus" onChange={(event) => {
          const focus = focuses.find((item) => item === readSerializedValue(event));
          if (focus) change((d) => ({ ...d, focus }));
        }}>
          <option value="layout">{t('التقسيمة', 'Layout')}</option>
          <option value="light">{t('الإضاءة', 'Light')}</option>
          <option value="approach">{t('الوصول للمدخل', 'Approach')}</option>
        </select>
      </label>
      <button type="button" style={button} data-testid="shoot-suggestions" aria-pressed={draft.suggestions} disabled={disabled || stale}
        onClick={() => draft.suggestions
          ? change((d) => toggleSuggestions(d, evidence))
          : withCurrentSource((d) => toggleSuggestions(d, evidence))}>
        {draft.suggestions ? t('وقف الاقتراحات وكمّل يدوي', 'Turn suggestions off') : t('اقترح نصوص محلية من غير ذكاء اصطناعي', 'Suggest local copy without AI')}
      </button>
    </div>
    <div style={{ ...row, alignItems: 'start' }}>{fields.map((key) => {
      const hook = hooks.find((item) => item === key);
      const input = (event: unknown) => {
        const value = readSerializedValue(event);
        if (value !== undefined) change((d) => editText(d, key, value));
      };
      return <div key={key} style={{ ...stack, flex: hook ? '1 1 29%' : '1 1 46%', minWidth: 'min(220px, 100%)' }}>
        <label style={stack}>{labels[key]}
          <textarea style={{ ...field, direction: 'rtl' }} rows={3} value={draft[key]} data-testid={`shoot-${key}`}
            disabled={disabled} onInput={input} onChange={input} />
        </label>
        {hook && draft.suggestions && <button type="button" style={button} disabled={disabled || stale || draft.edited.includes(hook)}
          data-testid={`shoot-regenerate-${hook}`} onClick={() => withCurrentSource((d) => regenerate(d, evidence, hook))}>
          {draft.edited.includes(hook) ? t('تعديلك محفوظ من التغيير', 'Your edit is protected') : t('اقترح بداية تانية', 'Suggest another opening')}
        </button>}
        {key === 'page' && draft.page && !stale && price && <span>{t('سطر السعر من العرض', 'Price line from listing')} · {price}</span>}
      </div>;
    })}</div>
    {!validDraft(draft) && <span role="alert">{t('سيب الأرقام وشروط الدفع لمصدر العرض. بلاش بيانات خاصة أو روابط. الحد ٢٠٠٠ حرف للنص.', 'Use the listing for numbers and terms. Omit contacts and links. Limit each field to 2,000 characters.')}</span>}
    <div style={row}>
      <button type="button" style={{ ...button, color: '#fff', background: '#126456' }} data-testid="shoot-save"
        disabled={disabled || !validDraft(draft) || error === 'conflict'} onClick={() => {
          if (!active.current) return;
          const { draft, revision, evidenceKey } = active.current;
          void send({ action: 'save', campaignId, listingId, draft, revision, evidenceKey });
        }}>{t('احفظ الخطة', 'Save brief')}</button>
      {saved && <span role="status" data-testid="shoot-saved">{t('اتحفظت الخطة', 'Brief saved')}</span>}
      {alert}
      {error && <button type="button" data-testid="shoot-reload" style={button} disabled={disabled} onClick={read}>{t('سيب تعديلاتك وافتح آخر نسخة', 'Discard changes and reload')}</button>}
    </div>
  </div></>;
};
