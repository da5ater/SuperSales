import { useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, closeSidePanel, navigate, unmountFrontComponent } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { CALLER_LOOKUP } from 'src/ids';
import { phoneKey } from 'src/jobs/phone';
import { type Caller, type CallerAnswer } from 'src/logic-functions/caller-lookup.logic-function';

type Edit = 'create' | 'share' | 'reassign' | 'add';

type Search = { status: 'idle' | 'searching' | 'opening' | 'saving' }
  | { status: 'error'; reason: string }
  | { status: 'found'; matches: Caller[]; revision?: string; selected?: Caller; edit?: Edit };

const field = { padding: '10px 12px', borderRadius: 8, border: '1px solid #a1a1aa', font: 'inherit', minWidth: 0 };
const button = { ...field, background: '#1d4ed8', color: '#fff', cursor: 'pointer' };

const Identity = ({ person }: { person: Caller }) => {
  const { t } = useOfficeLanguage();
  return (
    <span>
      <bdi>{person.name || t('بدون اسم', 'Unnamed')}</bdi>
      {' · '}
      {person.ending ? <bdi dir="ltr" style={{ direction: 'ltr', whiteSpace: 'nowrap' }}>•••• {person.ending}</bdi> : t('من غير رقم', 'No number')}
    </span>
  );
};

const CallerLookup = () => {
  const { en, t, dir } = useOfficeLanguage();
  const actions = {
    create: t('متصل جديد', 'New caller'),
    share: t('شخص تاني على نفس الرقم', 'Another person shares this number'),
    reassign: t('الرقم انتقل لشخص تاني', 'Number transferred to someone else'),
    add: t('إضافة رقم تاني لنفس الشخص', 'Add another number for this person'),
  };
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
      setSearch({ status: 'error', reason: t('مقدرناش نبحث دلوقتي. جرّب تاني.', 'Search failed. Try again.') });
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
      setSearch({ status: 'error', reason: t('مقدرناش نفتح الملف. ابحث تاني.', 'Could not open the record. Search again.') });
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
      else setSearch({ status: 'error', reason: answer.ok ? t('ابحث تاني.', 'Search again.') : answer.reason });
    } catch {
      setSearch({ status: 'error', reason: t('راجع نتيجة البحث قبل ما تعيد الحفظ.', 'Check the search results before saving again.') });
    } finally {
      pending.current = false;
    }
  };
  return (
    <div dir={dir} data-testid="caller-panel" style={{ direction: dir, boxSizing: 'border-box', width: '100%', display: 'flex', flexDirection: 'column', gap: 12, padding: 16, overflowWrap: 'anywhere' }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>{t('مين بيتصل؟', 'Who’s calling?')}</h2>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {t('الاسم أو رقم التليفون', 'Name or phone number')}
        <input dir={numeric ? 'ltr' : 'auto'} style={{ ...field, direction: numeric ? 'ltr' : dir }} value={query} disabled={busy} onInput={change} onChange={change} data-testid="caller-query" />
      </label>
      <button type="button" style={button} disabled={busy || !query.trim()} onClick={() => void find()} data-testid="caller-search">
        {search.status === 'searching' ? t('بندور…', 'Searching…') : t('بحث', 'Search')}
      </button>
      {search.status === 'error' && <span role="alert">{widgetLabel(search.reason, en)}</span>}
      {search.status === 'found' && !selected && !edit && (
        <>
          <span role="status">{search.matches.length ? t('اسأل المتصل عن اسمه ورقمه قبل ما تختار. الرقم ممكن يكون مشترك.', 'Ask the caller for their name and number before choosing. The number may be shared.') : t('مفيش حد بالبيانات دي. جرّب اسم أو رقم تاني.', 'No matches found. Try a different name or number.')}</span>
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
                {ambiguous && t(' · البيانات مش كفاية للتأكيد', ' · Insufficient details to confirm')}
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
          <span>{t('اتأكدت إن ده الشخص اللي معاك على الخط؟', 'Have you confirmed this is the person on the line?')}</span>
          <button type="button" style={button} data-testid="caller-confirm" onClick={() => void open(selected.id)}>{t('أيوه، افتح الملف', 'Yes, open record')}</button>
          <button type="button" style={field} onClick={() => begin('add')}>{actions.add}</button>
          <button type="button" style={field} onClick={() => setSearch({ ...search, selected: undefined })}>{t('ارجع للنتايج', 'Back to results')}</button>
        </>
      )}
      {search.status === 'saving' && <span role="status">{t('بنسجّل…', 'Saving…')}</span>}
      {search.status === 'found' && edit && (
        <>
          <strong>{actions[edit]}</strong>
          {selected && <Identity person={selected} />}
          {edit === 'reassign' && <span>{t('هنشيل الرقم من', 'We will remove the number from')} <Identity person={search.matches[0]} />{t('. كل ملاحظاته هتفضل في ملفه.', '. All their notes will stay in their record.')}</span>}
          {edit === 'share' && <span>{t('الرقم هيفضل على الملفين. كل واحد له سجل منفصل.', 'Both records will keep the number and their own history.')}</span>}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {edit === 'add' ? t('الرقم المصري التاني', 'Second Egyptian phone number') : t('اسم المتصل بالكامل', 'Caller’s full name')}
            <input dir={edit === 'add' ? 'ltr' : 'auto'} style={{ ...field, direction: edit === 'add' ? 'ltr' : dir }} value={value} onInput={input} onChange={input} data-testid="caller-value" />
          </label>
          <button type="button" style={button} disabled={!value.trim()} onClick={() => void save()} data-testid="caller-save">
            {edit === 'add' ? t('اتأكدت من صاحب الرقم، ضيفه', 'Owner confirmed, add number') : edit === 'reassign' ? t('اتأكدت، انقل الرقم وافتح ملف جديد', 'Confirmed, transfer number and create record') : t('اتأكدت، افتح ملف جديد', 'Confirmed, create record')}
          </button>
          <button type="button" style={field} onClick={() => setSearch({ ...search, edit: undefined })}>{t('إلغاء', 'Cancel')}</button>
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
