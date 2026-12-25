import { useEffect, useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type QuestionBoard, type QuestionCommand, type QuestionResult } from 'src/vivia/type-questions';

const row = { display: 'flex', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', alignItems: 'center', flexWrap: 'wrap', gap: 6 } as const;
const stack = { display: 'grid', gap: 6, minWidth: 0, overflowWrap: 'anywhere' } as const;
const button = { maxWidth: '100%', whiteSpace: 'normal' as const, overflowWrap: 'anywhere' as const, cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const input = { unicodeBidi: 'plaintext', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', border: '1px solid #94a3b8', borderRadius: 4, padding: 5, font: 'inherit' } as const;
const empty = { detail: '', reference: '', note: '' };

export const TypeQuestions = ({ listingId, propertyId, propertyType }: { listingId: string; propertyId: string; propertyType: string }) => {
  const { t, dir, locale } = useOfficeLanguage();
  const [board, setBoard] = useState<QuestionBoard>();
  const [expanded, setExpanded] = useState(false);
  const [channel, setChannel] = useState<'facebook' | 'call'>('facebook');
  const [example, setExample] = useState(empty);
  const [error, setError] = useState<'invalid' | 'duplicate' | 'changed' | 'failed'>();
  const [busy, setBusy] = useState(true);
  const pending = useRef(false);
  const send = async (command: QuestionCommand) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await callRoute<QuestionResult>('/type-questions', { listingId, propertyType, propertyId, command });
      if ('error' in result) {
        if (result.error === 'access') {
          setBoard(undefined);
          return;
        }
        if (result.error === 'changed') setBoard(undefined);
        setError(result.error);
        return;
      }
      setBoard(result);
      if (command.op === 'record') setExample({ ...empty, detail: command.detail });
    } catch {
      setError('failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  useEffect(() => { void send({ op: 'read' }); }, [listingId, propertyId, propertyType]);
  if (!board && !error && !busy) return null;
  const errors = {
    invalid: t('راجع التفصيلة والمصدر والنص.', 'Check the detail, source and text.'),
    duplicate: t('المصدر ده متسجل قبل كده. إعادة النشر مش مثال جديد.', 'Already recorded. A repost does not count twice.'),
    changed: t('السجل اتغيّر. حدّث الأسئلة وراجعها.', 'The record changed. Refresh and review the questions.'),
    failed: t('مقدرتش أتأكد من النتيجة. حدّث الأسئلة.', 'Could not confirm the result. Refresh the questions.'),
  };
  const date = (at: string) => new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo' });
  const labels = {
    detail: t('التفصيلة الناقصة', 'Missing detail'),
    reference: t('مرجع المصدر الأصلي', 'Original reference'),
    note: t('نص الاعتراض أو ملخص المكالمة', 'Objection or call summary'),
  };
  return <div style={{ ...stack, direction: dir }}>
    <div style={row}>
      {board && <button type="button" style={button} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? t('اقفل الاعتراضات', 'Close objections') : t('راجع الاعتراضات المتكررة', 'Review repeated objections')}
      </button>}
      {(expanded || error) && <button type="button" style={button} disabled={busy} onClick={() => void send({ op: 'read' })}>
        {t('حدّث أسئلة النوع', 'Refresh type questions')}
      </button>}
    </div>
    {busy && <span role="status">{t('براجع الأسئلة…', 'Checking questions…')}</span>}
    {error && <span role="alert">{errors[error]}</span>}
    {board && expanded && <div style={stack}>
      <span>{t('سجّل مثالين من مصدرين مختلفين لنفس التفصيلة. مفيش إرسال، والسؤال مش هيظهر غير بعد الموافقة.', 'Record two original sources for the same detail. Questions stay private and only appear after approval.')}</span>
      <div style={row}>{(['facebook', 'call'] as const).map((source) =>
        <button key={source} type="button" style={button} disabled={busy} aria-pressed={channel === source} onClick={() => setChannel(source)}>
          {channel === source ? '✓ ' : ''}{source === 'facebook' ? t('فيسبوك', 'Facebook') : t('مكالمة', 'Call')}
        </button>)}</div>
      {(['detail', 'reference', 'note'] as const).map((field) => <label key={field} style={row}>
        {labels[field]}
        <input dir="auto" style={input} value={example[field]} disabled={busy} data-escape-value=""
          maxLength={field === 'detail' ? 100 : field === 'reference' ? 200 : 500}
          onInput={(event) => {
            const value = readSerializedValue(event);
            if (value !== undefined) setExample((old) => ({ ...old, [field]: value }));
          }}
          onKeyDown={(event) => { if (event.key === 'Escape') setExample((old) => ({ ...old, [field]: '' })); }} />
      </label>)}
      <div style={row}>
        <button type="button" style={button} disabled={busy || Object.values(example).some((value) => !value.trim())}
          onClick={() => void send({ op: 'record', ...example, channel })}>{t('سجّل مثال', 'Add example')}</button>
      </div>
    </div>}
    {board?.questions.map((q) => {
      if (!expanded && q.state !== 'approved') return null;
      const target = { id: q.id, version: q.version };
      return <div key={q.id} style={{ ...stack, borderTop: '1px solid #94a3b8', paddingTop: 6 }}>
        {expanded && <>
          <strong><bdi>{q.detail}</bdi> · {q.examples.length.toLocaleString(locale)}</strong>
          {q.examples.map((example, index) => <div key={index}>
            {example.channel === 'facebook' ? t('فيسبوك', 'Facebook') : t('مكالمة', 'Call')} · <bdi>{example.reference}</bdi> · <bdi>{date(example.at)}</bdi>
            <div style={{ unicodeBidi: 'plaintext' }}><bdi>{example.note}</bdi></div>
          </div>)}
          {q.state === 'collecting' && <div style={row}>
            <button type="button" style={button} disabled={busy} onClick={() => setExample({ ...example, detail: q.detail })}>
              {t('سجّل مصدر تاني لنفس التفصيلة', 'Use this detail for a second source')}
            </button>
          </div>}
          {q.state === 'pending' && <QuestionInput key={q.version} value={q.question} busy={busy}
            save={(value) => void send({ ...target, op: 'edit', value })}
            decide={(op) => void send({ ...target, op })} />}
          {(q.state === 'dismissed' || q.state === 'approved') && <span>
            {q.state === 'dismissed' ? t('مرفوض', 'Dismissed') : t('معتمد', 'Approved')} · <bdi>{date(q.decision.at)}</bdi>
          </span>}
        </>}
        {q.state === 'approved' && <QuestionInput key={q.answer?.version ?? q.version} label={q.question} value={q.answer?.answer ?? ''}
          busy={busy} save={(value) => void send({ ...target, op: 'answer', value, answerVersion: q.answer?.version })} />}
      </div>;
    })}
  </div>;
};

const QuestionInput = ({ label, value, busy, save, decide }: {
  label?: string; value: string; busy: boolean; save: (next: string) => void; decide?: (op: 'approve' | 'dismiss') => void;
}) => {
  const { t } = useOfficeLanguage();
  const [draft, setDraft] = useState(value);
  const current = useRef(value);
  const change = (text: string) => {
    current.current = text;
    setDraft(text);
  };
  const dirty = draft !== value;
  return <div style={row}>
    <label style={row}>
      <bdi>{label ?? t('السؤال المقترح', 'Proposed question')}</bdi>
      <input dir="auto" style={input} value={draft} disabled={busy} data-escape-value={value}
        maxLength={decide ? 200 : 500} placeholder={decide ? undefined : t('مش معروف', 'Unknown')}
        onInput={(event) => change(readSerializedValue(event) ?? current.current)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') change(value);
          if (event.key === 'Enter' && current.current !== value && (!decide || current.current.trim())) save(current.current);
        }} />
    </label>
    <button type="button" style={button} disabled={busy || !dirty || (!!decide && !draft.trim())} onClick={() => save(current.current)}>
      {decide ? t('احفظ التعديل', 'Save edit') : t('احفظ الإجابة', 'Save answer')}
    </button>
    {decide && <>
      <button type="button" style={button} disabled={busy || dirty} onClick={() => { if (current.current === value) decide('approve'); }}>
        {t('اعتمد السؤال للنوع ده', 'Approve for this type')}
      </button>
      <button type="button" style={button} disabled={busy || dirty} onClick={() => { if (current.current === value) decide('dismiss'); }}>
        {t('ارفض الاقتراح', 'Dismiss proposal')}
      </button>
    </>}
  </div>;
};
