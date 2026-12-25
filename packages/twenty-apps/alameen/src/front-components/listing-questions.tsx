import { useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { answers, appliesToProperty, type Board, type Command, prompts, topics } from 'src/vivia/answer';

const button = { cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } as const;
const open = (objectNameSingular: string, objectRecordId: string) =>
  navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

export const ListingQuestions = ({ listingId, propertyType, revision, disabled, onSaving }: {
  listingId: string; propertyType?: string | null; revision: string | null; disabled: boolean; onSaving?: (saving: boolean) => void;
}) => {
  const [board, setBoard] = useState<Board>();
  const [conversation, choose] = useState('أ');
  const [words, setWords] = useState(appliesToProperty('floor', propertyType) ? prompts.floor : prompts.size);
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
      setError('مقدرتش أتأكد من النتيجة. حدّث الأسئلة وحاول تاني.');
    } finally {
      pending.current = false;
      setBusy(false);
      onSaving?.(false);
    }
  };
  const locked = busy || disabled;
  const question = board?.rows.find((q) => q.id === board.pendingId);
  return <div style={{ display: 'grid', gap: 8, overflowWrap: 'anywhere' }}>
    <div style={row}>
      <strong>الأسئلة والمتابعة</strong>
      <button type="button" style={button} disabled={locked} onClick={() => void send({ op: 'read' })}>{board || error ? 'حدّث الأسئلة' : 'راجع الأسئلة'}</button>
      {board && <button type="button" style={button} disabled={locked} onClick={() => setBoard(undefined)}>اقفل الأسئلة</button>}
      {busy && <span role="status">براجع الأسئلة…</span>}
      {error && <span role="alert">{error}</span>}
    </div>
    {board && <>
      <div style={row}>
        <strong>تجربة فقط · مفيش إرسال</strong>
        {['أ', 'ب', 'ج'].map((label) => <button key={label} type="button" style={button} disabled={locked} aria-pressed={label === conversation}
          onClick={() => { choose(label); setBoard({ ...board, reply: '', pendingId: '' }); }}>{label === conversation ? '✓ ' : ''}محادثة {label}</button>)}
      </div>
      <div style={row}>
        {topics.filter((topic) => appliesToProperty(topic, propertyType)).map((topic) => <button key={topic} type="button" style={button} disabled={locked} onClick={() => setWords(prompts[topic])}>{prompts[topic]}</button>)}
      </div>
      <div style={row}>
        <label>سؤال العميل <input style={{ maxWidth: '100%', boxSizing: 'border-box' }} value={words} readOnly={locked}
          onInput={(e) => setWords(readSerializedValue(e) ?? '')} /></label>
        <button type="button" style={button} disabled={locked || !words.trim()} onClick={() => void send({ op: 'ask', conversation, words })}>اسأل فيفيا</button>
      </div>
      {!!board.buyers?.length && <div style={row}>
        <strong>متابعة مكتب من معاينة تمت · مفيش إرسال</strong>
        {board.buyers.map((buyer) => <button key={buyer.id} type="button" style={button} disabled={locked}
          aria-pressed={selected?.id === buyer.id && selected.buyerId === buyer.buyerId} onClick={() => select(buyer)}>{selected?.id === buyer.id && selected.buyerId === buyer.buyerId ? '✓ ' : ''}{buyer.name}</button>)}
        {selected && board.buyers.some((b) => b.id === selected.id && b.buyerId === selected.buyerId) && <>
          <button type="button" style={button} onClick={() => void open('viewing', selected.id)}>افتح المعاينة</button>
          <button type="button" style={button} disabled={locked || !words.trim()}
            onClick={() => void send({ op: 'record', words, viewingId: selected.id, buyerId: selected.buyerId })}>سجل متابعة داخلية</button>
        </>}
      </div>}
      {board.reply && <div role="status">{board.reply}
        {question && <button type="button" style={button} disabled={locked}
          onClick={() => void send({ op: 'accept', id: question.id, version: board.pendingToken, conversation })}>آه، اتأكد لي</button>}
      </div>}
      <div style={row}>
        <span>لو الإجابة ناقصة، راجع {board.to} · من غير تواصل تلقائي</span>
        {board.person && <button type="button" style={button} onClick={() => void open('person', board.person!)}>افتح سجل {board.to}</button>}
      </div>
      {!board.rows.length && <span>لسه مفيش أسئلة للعرض ده.</span>}
      {board.rows.map((q) => {
        const target = { id: q.id, version: q.version };
        const choices = q.topic === 'terms' || q.topic === 'gas' ? answers[q.topic] : null;
        return <div key={q.id} style={{ display: 'grid', gap: 6, borderTop: '1px solid #94a3b8', paddingTop: 8 }}>
          <div style={row}><strong>{q.question}</strong> · {q.origin}
            <button type="button" style={button} onClick={() => void open('listingQuestion', q.id)}>افتح مصدر السؤال</button>
          </div>
          <span>{q.status} · {q.publicAnswer ? 'عام' : 'داخلي فقط'}{q.answer && ' · ' + q.answer}</span>
          <span>الدليل الداخلي · {q.evidence || 'مفيش دليل مسجّل'} {q.at && new Date(q.at).toLocaleString('ar-EG')}</span>
          {q.waiters.map((w) => <div key={w.conversation} style={row}>
            <span>{w.label} · {w.words.join(' / ')}</span>
            {w.person && <button type="button" style={button} onClick={() => void open('person', w.person!)}>صاحب السؤال</button>}
            {w.owner && <strong>{w.resolvedAt ? '✓ تمت المتابعة · ' + w.resolution : 'متابعة مفتوحة'} · المسؤول {w.owner}</strong>}
            {w.viewingId && <button type="button" style={button} onClick={() => void open('viewing', w.viewingId!)}>مصدر المتابعة</button>}
            {w.person && !w.viewingId && <span>مرجع الرسالة · {w.sources.join(' / ')}</span>}
            {w.owner && !w.resolvedAt && (!q.topic || w.viewingId) && <div style={row}>
              <button type="button" style={button} disabled={locked} onClick={() => setNote({ key: q.id + w.conversation, resolution: '', evidence: '' })}>سجل إجابة داخلية</button>
              {note.key === q.id + w.conversation && <>
                <label>الإجابة المؤكدة <input value={note.resolution} readOnly={locked} onInput={(e) => setNote({ ...note, resolution: readSerializedValue(e) ?? '' })} /></label>
                <label>مصدر التأكيد <input value={note.evidence} readOnly={locked} onInput={(e) => setNote({ ...note, evidence: readSerializedValue(e) ?? '' })} /></label>
                <button type="button" style={button} disabled={locked || !note.resolution.trim() || note.evidence.trim().length < 4}
                  onClick={() => void send({ ...target, op: 'resolve', conversation: w.conversation, evidence: note.evidence, resolution: note.resolution })}>اقفل المتابعة من غير نشر</button>
              </>}
            </div>}
            {w.owner && !w.resolvedAt && q.topic && !w.viewingId && <button type="button" style={button} disabled={locked}
              onClick={() => void send({ ...target, op: 'resolve', conversation: w.conversation })}>اقفل بإجابة مؤكدة</button>}
          </div>)}
          {choices && <div style={row}>
            <button type="button" style={button} disabled={locked} onClick={() => { setReview(review === q.id ? '' : q.id); setEvidence(''); setSource('document'); }}>راجع الدليل</button>
            {(['conflict', 'withdraw', 'expire'] as const).map((op) => (q.publicAnswer || op === 'conflict') &&
              <button key={op} type="button" style={button} disabled={locked} onClick={() => void send({ ...target, op })}>
                {op === 'conflict' ? 'فيه تعارض' : op === 'withdraw' ? 'اسحب الإجابة' : 'انهي الصلاحية'}</button>)}
            {review === q.id && <div style={row}>
              {(['document', 'owner'] as const).map((s) => (s === 'document' || board.to === 'المالك') &&
                <button key={s} type="button" style={button} disabled={locked} aria-pressed={source === s} onClick={() => setSource(s)}>
                  {source === s ? '✓ ' : ''}{s === 'owner' ? 'المالك' : 'مستند'}</button>)}
              <label>مرجع الدليل <input value={evidence} readOnly={locked} onInput={(e) => setEvidence(readSerializedValue(e) ?? '')} /></label>
              {(['yes', 'no'] as const).map((decision) => <button key={decision} type="button" style={button} disabled={locked || evidence.trim().length < 4}
                onClick={() => void send({ ...target, op: 'approve', decision, source, evidence })}>اعتمد للعميل ٧ أيام · {choices[decision]}</button>)}
            </div>}
          </div>}
        </div>;
      })}
    </>}
  </div>;
};
