import { useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { answers, appliesToProperty, type Board, type Command, prompts, topics } from 'src/vivia/answer';

const button = { cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } as const;
const open = (objectNameSingular: string, objectRecordId: string) =>
  navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

export const ListingQuestions = ({ listingId, propertyType, revision, disabled, onSaving }: {
  listingId: string; propertyType?: string | null; revision: string | null; disabled: boolean; onSaving?: (saving: boolean) => void;
}) => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const [board, setBoard] = useState<Board>();
  const [conversation, choose] = useState('أ');
  const [questionText, setQuestionText] = useState<{ topic: keyof typeof prompts } | { words: string }>({ topic: appliesToProperty('floor', propertyType) ? 'floor' : 'size' });
  const words = 'words' in questionText ? questionText.words : prompts[questionText.topic];
  const [selected, select] = useState<Board['buyers'][number]>();
  const [note, setNote] = useState({ key: '', resolution: '', evidence: '' });
  const [review, setReview] = useState('');
  const [source, setSource] = useState<'owner' | 'document'>('document');
  const [evidence, setEvidence] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const send = async (command: Command) => {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    onSaving?.(true);
    setError('');
    try {
      const result = await callRoute<Board | { error: string }>('/listing-repair', {
        listingId, action: 'questions', value: { propertyId: board?.propertyId, revision, ...command },
      });
      if ('error' in result) { setError(result.error); setBoard(undefined); }
      else setBoard(result);
      setNote({ key: '', resolution: '', evidence: '' });
      setReview('');
      setEvidence('');
    } catch {
      setBoard(undefined);
      setError(t('مقدرتش أتأكد من النتيجة. حدّث الأسئلة وحاول تاني.', 'Could not confirm the result. Refresh the questions and try again.'));
    } finally {
      pending.current = false;
      setBusy(false);
      onSaving?.(false);
    }
  };
  const followUp = {
    floor: t('اطلب من المكتب تأكيد الدور', 'Ask the office to confirm the floor'),
    rooms: t('اطلب من المكتب تأكيد عدد الأوض', 'Ask the office to confirm the room count'),
    size: t('اطلب من المكتب تأكيد المساحة', 'Ask the office to confirm the size'),
    terms: t('اطلب من المكتب تأكيد شروط التقسيط', 'Ask the office to confirm the installment terms'),
    gas: t('اطلب من المكتب تأكيد وجود عداد الغاز', 'Ask the office to confirm the gas meter'),
  };
  const questionLabel = (q: Board['rows'][number]) => q.topic ? widgetLabel(prompts[q.topic], en) : q.question;
  const locked = busy || disabled;
  const question = board?.rows.find((q) => q.id === board.pendingId);
  return <div dir={dir} style={{ direction: dir, display: 'grid', gap: 8, overflowWrap: 'anywhere' }}>
    <div style={row}>
      <strong>{t('الأسئلة والمتابعة', 'Questions and follow-up')}</strong>
      <button type="button" style={button} disabled={locked} onClick={() => void send({ op: 'read' })}>{board || error ? t('حدّث الأسئلة', 'Refresh questions') : t('راجع الأسئلة', 'Review questions')}</button>
      {board && <button type="button" style={button} disabled={locked} onClick={() => setBoard(undefined)}>{t('اقفل الأسئلة', 'Close questions')}</button>}
      {busy && <span role="status">{t('براجع الأسئلة…', 'Checking questions…')}</span>}
      {error && <span role="alert">{widgetLabel(error, en)}</span>}
    </div>
    {board && <>
      <div style={row}>
        <strong>{t('تجربة فقط · مفيش إرسال', 'Test only · No messages sent')}</strong>
        {['أ', 'ب', 'ج'].map((label, index) => <button key={label} type="button" style={button} disabled={locked} aria-pressed={label === conversation}
          onClick={() => { choose(label); setBoard({ ...board, reply: '', pendingId: '' }); }}>{label === conversation ? '✓ ' : ''}{t('محادثة', 'Conversation')} {en ? ['A', 'B', 'C'][index] : label}</button>)}
      </div>
      <div style={row}>
        {topics.filter((topic) => appliesToProperty(topic, propertyType)).map((topic) => <button key={topic} type="button" style={button} disabled={locked} onClick={() => setQuestionText({ topic })}>{widgetLabel(prompts[topic], en)}</button>)}
      </div>
      <div style={row}>
        <label>{t('سؤال العميل', 'Customer question')} <input dir="auto" style={{ maxWidth: '100%', boxSizing: 'border-box' }} value={'words' in questionText ? words : widgetLabel(words, en)} readOnly={locked}
          onInput={(e) => setQuestionText({ words: readSerializedValue(e) ?? '' })} /></label>
        <button type="button" style={button} disabled={locked || !words.trim()} onClick={() => void send({ op: 'ask', conversation, words })}>{t('اسأل فيفيا', 'Ask Vivia')}</button>
      </div>
      {!!board.buyers?.length && <div style={row}>
        <strong>{t('متابعة مكتب من معاينة تمت · مفيش إرسال', 'Office follow-up after a completed viewing · No messages sent')}</strong>
        {board.buyers.map((buyer) => <button key={buyer.id} type="button" style={button} disabled={locked}
          aria-pressed={selected?.id === buyer.id && selected.buyerId === buyer.buyerId} onClick={() => select(buyer)}>{selected?.id === buyer.id && selected.buyerId === buyer.buyerId ? '✓ ' : ''}<bdi>{buyer.name}</bdi></button>)}
        {selected && board.buyers.some((b) => b.id === selected.id && b.buyerId === selected.buyerId) && <>
          <button type="button" style={button} onClick={() => void open('viewing', selected.id)}>{t('افتح المعاينة', 'Open viewing')}</button>
          <button type="button" style={button} disabled={locked || !words.trim()}
            onClick={() => void send({ op: 'record', words, viewingId: selected.id, buyerId: selected.buyerId })}>{t('سجل متابعة داخلية', 'Log internal follow-up')}</button>
        </>}
      </div>}
      {board.reply && <div role="status">
        {question && <div><strong><bdi>{questionLabel(question)}</bdi></strong></div>}
        <bdi>{board.reply}</bdi>
        {question && <div style={row}>
          <button type="button" style={button} disabled={locked}
            onClick={() => void send({ op: 'accept', id: question.id, version: board.pendingToken, conversation })}>
            {question.topic ? followUp[question.topic] : t('اطلب من المكتب مراجعة السؤال ده', 'Ask the office to check this question')}
          </button>
          <button type="button" style={button} disabled={locked} onClick={() => setBoard({
            ...board, pendingId: '', pendingToken: '',
            reply: t('مفيش متابعة جديدة ومفيش رسالة اتبعتت.', 'No new follow-up. No message sent.'),
          })}>{t('رفض', 'Decline')}</button>
        </div>}
      </div>}
      <div style={row}>
        <span>{t('لو الإجابة ناقصة، راجع', 'For missing answers, check with')} {widgetLabel(board.to, en)} {t('· من غير تواصل تلقائي', '· No automatic contact')}</span>
        {board.person && <button type="button" style={button} onClick={() => void open('person', board.person!)}>{t('افتح سجل', 'Open record for')} {widgetLabel(board.to, en)}</button>}
      </div>
      {!board.rows.length && <span>{t('لسه مفيش أسئلة للعرض ده.', 'No questions for this listing yet.')}</span>}
      {board.rows.map((q) => {
        const target = { id: q.id, version: q.version };
        const choices = q.topic === 'terms' || q.topic === 'gas' ? answers[q.topic] : null;
        return <div key={q.id} style={{ display: 'grid', gap: 6, borderTop: '1px solid #94a3b8', paddingTop: 8 }}>
          <div style={row}><strong><bdi>{q.question}</bdi></strong> · {widgetLabel(q.origin, en)}
            <button type="button" style={button} onClick={() => void open('listingQuestion', q.id)}>{t('افتح مصدر السؤال', 'Open question source')}</button>
          </div>
          <span>{widgetLabel(q.status, en)} · {q.publicAnswer ? t('عام', 'Public') : t('داخلي فقط', 'Internal only')}{q.answer && <> · <bdi>{q.answer}</bdi></>}</span>
          <span>{t('الدليل الداخلي ·', 'Internal evidence ·')} <bdi>{q.evidence || t('مفيش دليل مسجّل', 'No evidence recorded')}</bdi> {q.at && new Date(q.at).toLocaleString(locale, { timeZone: 'Africa/Cairo' })}</span>
          {q.waiters.map((w) => <div key={w.conversation} style={row}>
            <span><bdi>{w.viewingId ? w.label : w.person ? w.label.replace(/^محادثة /, t('محادثة ', 'Conversation ')) : widgetLabel(w.label, en)}</bdi> · <bdi>{w.words.join(' / ')}</bdi></span>
            {w.person && <button type="button" style={button} onClick={() => void open('person', w.person!)}>{t('صاحب السؤال', 'Asked by')}</button>}
            {w.owner && <strong>
              {w.resolvedAt ? <>{t('✓ تمت المتابعة · ', '✓ Follow-up completed · ')}<bdi>{w.resolution}</bdi></>
                : <>{t('متابعة مفتوحة', 'Open follow-up')} · <bdi>{questionLabel(q)}</bdi></>}
              {' '}{t('· المسؤول', '· Assigned to')} <bdi>{w.owner}</bdi>
            </strong>}
            {w.viewingId && <button type="button" style={button} onClick={() => void open('viewing', w.viewingId!)}>{t('مصدر المتابعة', 'Follow-up source')}</button>}
            {w.person && !w.viewingId && <span>{t('مرجع الرسالة ·', 'Message reference ·')} <bdi>{w.sources.join(' / ')}</bdi></span>}
            {w.owner && !w.resolvedAt && (!q.topic || w.viewingId) && <div style={row}>
              <button type="button" style={button} disabled={locked} onClick={() => setNote({ key: q.id + w.conversation, resolution: '', evidence: '' })}>{t('سجل إجابة داخلية', 'Record internal answer')}</button>
              {note.key === q.id + w.conversation && <>
                <label>{t('الإجابة المؤكدة', 'Confirmed answer')} <input dir="auto" value={note.resolution} readOnly={locked} onInput={(e) => setNote({ ...note, resolution: readSerializedValue(e) ?? '' })} /></label>
                <label>{t('مصدر التأكيد', 'Confirmation source')} <input dir="auto" value={note.evidence} readOnly={locked} onInput={(e) => setNote({ ...note, evidence: readSerializedValue(e) ?? '' })} /></label>
                <button type="button" style={button} disabled={locked || !note.resolution.trim() || note.evidence.trim().length < 4}
                  onClick={() => void send({ ...target, op: 'resolve', conversation: w.conversation, evidence: note.evidence, resolution: note.resolution })}>{t('اقفل المتابعة من غير نشر', 'Close follow-up without publishing')}</button>
              </>}
            </div>}
            {w.owner && !w.resolvedAt && q.topic && !w.viewingId && <button type="button" style={button} disabled={locked}
              onClick={() => void send({ ...target, op: 'resolve', conversation: w.conversation })}>{t('اقفل بإجابة مؤكدة', 'Close with confirmed answer')}</button>}
          </div>)}
          {choices && <div style={row}>
            <button type="button" style={button} disabled={locked} onClick={() => { setReview(review === q.id ? '' : q.id); setEvidence(''); setSource('document'); }}>{t('راجع الدليل', 'Review evidence')}</button>
            {(['conflict', 'withdraw', 'expire'] as const).map((op) => (q.publicAnswer || op === 'conflict') &&
              <button key={op} type="button" style={button} disabled={locked} onClick={() => void send({ ...target, op })}>
                {op === 'conflict' ? t('فيه تعارض', 'Flag conflict') : op === 'withdraw' ? t('اسحب الإجابة', 'Withdraw answer') : t('انهي الصلاحية', 'Expire answer')}</button>)}
            {review === q.id && <div style={row}>
              {(['document', 'owner'] as const).map((s) => (s === 'document' || board.to === 'المالك') &&
                <button key={s} type="button" style={button} disabled={locked} aria-pressed={source === s} onClick={() => setSource(s)}>
                  {source === s ? '✓ ' : ''}{s === 'owner' ? t('المالك', 'Owner') : t('مستند', 'Document')}</button>)}
              <label>{t('مرجع الدليل', 'Evidence reference')} <input dir="auto" value={evidence} readOnly={locked} onInput={(e) => setEvidence(readSerializedValue(e) ?? '')} /></label>
              {(['yes', 'no'] as const).map((decision) => <button key={decision} type="button" style={button} disabled={locked || evidence.trim().length < 4}
                onClick={() => void send({ ...target, op: 'approve', decision, source, evidence })}>{t('اعتمد للعميل ٧ أيام ·', 'Approve for customers for 7 days ·')} {widgetLabel(choices[decision], en)}</button>)}
            </div>}
          </div>}
        </div>;
      })}
    </>}
  </div>;
};
