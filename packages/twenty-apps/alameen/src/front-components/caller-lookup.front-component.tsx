import { useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, closeSidePanel, navigate, unmountFrontComponent } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { phoneKey } from 'src/jobs/phone';
import { CALLER_LOOKUP } from 'src/ids';
import { type Caller, type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';

type Edit = 'create' | 'share' | 'reassign' | 'add';
const actions = {
  create: 'متصل جديد',
  share: 'شخص تاني على نفس الرقم',
  reassign: 'الرقم انتقل لشخص تاني',
  add: 'إضافة رقم تاني لنفس الشخص',
};

type Search = { status: 'idle' | 'searching' | 'opening' | 'saving' }
  | { status: 'error'; reason: string }
  | { status: 'found'; matches: Caller[]; revision?: string; selected?: Caller; edit?: Edit };

const field = { padding: '10px 12px', borderRadius: 8, border: '1px solid #a1a1aa', font: 'inherit', minWidth: 0 };
const button = { ...field, background: '#1d4ed8', color: '#fff', cursor: 'pointer' };

const Identity = ({ person }: { person: Caller }) => (
  <span>
    <bdi>{person.name || 'بدون اسم'}</bdi>
    {' · '}
    {person.ending ? <bdi dir="ltr" style={{ direction: 'ltr', whiteSpace: 'nowrap' }}>•••• {person.ending}</bdi> : 'من غير رقم'}
  </span>
);

const CallerLookup = () => {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({ status: 'idle' });
  const [value, setValue] = useState('');
  const pending = useRef(false);
  const busy = search.status === 'searching' || search.status === 'opening' || search.status === 'saving';
  const numeric = /^[+\p{Nd} ().-]+$/u.test(query);
  const egyptian = numeric && phoneKey({ number: query })?.startsWith('+20');

  const change = (event: unknown) => {
    const value = readSerializedValue(event);
    if (value !== undefined && value !== query) {
      setQuery(value);
      setSearch({ status: 'idle' });
    }
  };

  const find = async () => {
    if (pending.current) return;
    pending.current = true;
    setSearch({ status: 'searching' });
    try {
      const answer = await callRoute<CallerAnswer>('/caller-lookup', { query, review: true });
      setSearch(answer.ok ? { status: 'found', matches: answer.matches, revision: answer.revision } : { status: 'error', reason: answer.reason });
    } catch {
      setSearch({ status: 'error', reason: 'مقدرناش نبحث دلوقتي. جرّب تاني.' });
    } finally {
      pending.current = false;
    }
  };

  const open = async (id: string) => {
    setSearch({ status: 'opening' });
    try {
      await navigate(AppPath.RecordShowPage, { objectNameSingular: 'person', objectRecordId: id });
      unmountFrontComponent();
      closeSidePanel();
    } catch {
      setSearch({ status: 'error', reason: 'مقدرناش نفتح الملف. ابحث تاني.' });
    }
  };

  const selected = search.status === 'found' && search.selected;
  const edit = search.status === 'found' && search.edit;
  const begin = (action: Edit) => {
    if (search.status !== 'found') return;
    setValue('');
    setSearch({ ...search, edit: action });
  };
  const input = (event: unknown) => setValue(readSerializedValue(event) ?? '');
  const save = async () => {
    if (search.status !== 'found' || !edit || pending.current) return;
    pending.current = true;
    setSearch({ status: 'saving' });
    try {
      const answer = await callRoute<CallerAnswer>('/caller-lookup', {
        query, revision: search.revision, confirmed: true, action: edit,
        personId: search.selected?.id, previousId: search.matches[0]?.id,
        ...(edit === 'add' ? { phone: value } : { name: value }),
      });
      if (answer.ok && answer.savedId) await open(answer.savedId);
      else setSearch({ status: 'error', reason: answer.ok ? 'ابحث تاني.' : answer.reason });
    } catch {
      setSearch({ status: 'error', reason: 'راجع نتيجة البحث قبل ما تعيد الحفظ.' });
    } finally {
      pending.current = false;
    }
  };
  return (
    <div dir="rtl" data-testid="caller-panel" style={{ direction: 'rtl', boxSizing: 'border-box', width: '100%', display: 'flex', flexDirection: 'column', gap: 12, padding: 16, overflowWrap: 'anywhere' }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>مين بيتصل؟</h2>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        الاسم أو رقم التليفون
        <input dir="auto" style={{ ...field, direction: numeric ? 'ltr' : 'rtl' }} value={query} disabled={busy} onInput={change} onChange={change} data-testid="caller-query" />
      </label>
      <button type="button" style={button} disabled={busy || !query.trim()} onClick={() => void find()} data-testid="caller-search">
        {search.status === 'searching' ? 'بندور…' : 'بحث'}
      </button>
      {search.status === 'error' && <span role="alert">{search.reason}</span>}
      {search.status === 'found' && !selected && !edit && (
        <>
          <span role="status">{search.matches.length ? 'اسأل المتصل عن اسمه ورقمه قبل ما تختار. الرقم ممكن يكون مشترك.' : 'مفيش حد بالبيانات دي. جرّب اسم أو رقم تاني.'}</span>
          {search.matches.map((person) => {
            const ambiguous = !person.name || search.matches.some((other) =>
              other.id !== person.id && other.name === person.name && other.ending === person.ending);
            return (
              <button
                type="button" key={person.id} data-testid="caller-match" disabled={ambiguous}
                style={{ ...field, textAlign: 'start', background: 'transparent', cursor: ambiguous ? 'default' : 'pointer' }}
                onClick={() => setSearch({ ...search, selected: person })}
              >
                <Identity person={person} />
                {ambiguous && ' · البيانات مش كفاية للتأكيد'}
              </button>
            );
          })}
          {egyptian && (search.matches.length ? <>
            <button type="button" style={field} onClick={() => begin('share')}>{actions.share}</button>
            {search.matches.length === 1 && search.matches[0].name &&
              <button type="button" style={field} onClick={() => begin('reassign')}>{actions.reassign}</button>}
          </> : <button type="button" style={field} onClick={() => begin('create')}>{actions.create}</button>)}
        </>
      )}
      {search.status === 'found' && selected && !edit && (
        <>
          <strong><Identity person={selected} /></strong>
          <span>اتأكدت إن ده الشخص اللي معاك على الخط؟</span>
          <button type="button" style={button} data-testid="caller-confirm" onClick={() => void open(selected.id)}>أيوه، افتح الملف</button>
          <button type="button" style={field} onClick={() => begin('add')}>{actions.add}</button>
          <button type="button" style={field} onClick={() => setSearch({ ...search, selected: undefined })}>ارجع للنتايج</button>
        </>
      )}
      {search.status === 'saving' && <span role="status">بنسجّل…</span>}
      {search.status === 'found' && edit && (
        <>
          <strong>{actions[edit]}</strong>
          {selected && <Identity person={selected} />}
          {edit === 'reassign' && <span>هنشيل الرقم من <Identity person={search.matches[0]} />. كل ملاحظاته هتفضل في ملفه.</span>}
          {edit === 'share' && <span>الرقم هيفضل على الملفين. كل واحد له سجل منفصل.</span>}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {edit === 'add' ? 'الرقم المصري التاني' : 'اسم المتصل بالكامل'}
            <input dir="auto" style={{ ...field, direction: edit === 'add' ? 'ltr' : 'rtl' }} value={value} onInput={input} onChange={input} data-testid="caller-value" />
          </label>
          <button type="button" style={button} disabled={!value.trim()} onClick={() => void save()} data-testid="caller-save">
            {edit === 'add' ? 'اتأكدت من صاحب الرقم، ضيفه' : edit === 'reassign' ? 'اتأكدت، انقل الرقم وافتح ملف جديد' : 'اتأكدت، افتح ملف جديد'}
          </button>
          <button type="button" style={field} onClick={() => setSearch({ ...search, edit: undefined })}>إلغاء</button>
        </>
      )}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: CALLER_LOOKUP.component,
  name: 'caller-lookup-front-component',
  description: 'تأكيد هوية المتصل قبل فتح الملف',
  component: CallerLookup,
});
