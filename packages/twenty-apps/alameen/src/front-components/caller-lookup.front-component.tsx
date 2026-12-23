import { useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, closeSidePanel, navigate, unmountFrontComponent } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { CALLER_LOOKUP } from 'src/ids';
import { type Caller, type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';

type Search = { status: 'idle' | 'searching' | 'opening' }
  | { status: 'error'; reason: string }
  | { status: 'found'; matches: Caller[]; selected?: Caller };

const field = { padding: '10px 12px', borderRadius: 8, border: '1px solid #a1a1aa', font: 'inherit', minWidth: 0 };
const button = { ...field, background: '#1d4ed8', color: '#fff', cursor: 'pointer' };

const Identity = ({ person }: { person: Caller }) => (
  <span>
    <bdi>{person.name || 'بدون اسم'}</bdi>
    {' · '}
    {person.ending ? <bdi dir="ltr">•••• {person.ending}</bdi> : 'من غير رقم'}
  </span>
);

const CallerLookup = () => {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({ status: 'idle' });
  const busy = search.status === 'searching' || search.status === 'opening';

  const change = (event: unknown) => {
    const value = readSerializedValue(event);
    if (value !== undefined && value !== query) {
      setQuery(value);
      setSearch({ status: 'idle' });
    }
  };

  const find = async () => {
    setSearch({ status: 'searching' });
    try {
      const answer = await callRoute<CallerAnswer>('/caller-lookup', { query });
      setSearch(answer.ok ? { status: 'found', matches: answer.matches } : { status: 'error', reason: answer.reason });
    } catch {
      setSearch({ status: 'error', reason: 'مقدرناش نبحث دلوقتي. جرّب تاني.' });
    }
  };

  const open = async (person: Caller) => {
    setSearch({ status: 'opening' });
    try {
      await navigate(AppPath.RecordShowPage, { objectNameSingular: 'person', objectRecordId: person.id });
      unmountFrontComponent();
      closeSidePanel();
    } catch {
      setSearch({ status: 'error', reason: 'مقدرناش نفتح الملف. ابحث تاني.' });
    }
  };

  const selected = search.status === 'found' && search.selected;
  return (
    <div dir="rtl" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, overflowWrap: 'anywhere' }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>مين بيتصل؟</h2>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        الاسم أو رقم التليفون
        <input dir="auto" style={field} value={query} disabled={busy} onInput={change} onChange={change} data-testid="caller-query" />
      </label>
      <button type="button" style={button} disabled={busy || !query.trim()} onClick={() => void find()} data-testid="caller-search">
        {search.status === 'searching' ? 'بندور…' : 'بحث'}
      </button>
      {search.status === 'error' && <span role="alert">{search.reason}</span>}
      {search.status === 'found' && !selected && (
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
        </>
      )}
      {search.status === 'found' && selected && (
        <>
          <strong><Identity person={selected} /></strong>
          <span>اتأكدت إن ده الشخص اللي معاك على الخط؟</span>
          <button type="button" style={button} data-testid="caller-confirm" onClick={() => void open(selected)}>أيوه، افتح الملف</button>
          <button type="button" style={{ ...field, cursor: 'pointer' }} onClick={() => setSearch({ status: 'found', matches: search.matches })}>ارجع للنتايج</button>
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
