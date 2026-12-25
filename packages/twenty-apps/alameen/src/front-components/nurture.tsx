import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { type Monthly, type MonthlyRow, type monthlyDraft } from 'src/decisions/nurture';
import { callRoute } from 'src/front-components/app-route';

const button = { font: 'inherit', color: 'inherit', cursor: 'pointer', background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, padding: '4px 10px' };
const actions = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } as const;
const open = (objectNameSingular: string, objectRecordId: string) => navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

type Controls = { onCall?: (id: string) => void };
type RowProps = Controls & { item: MonthlyRow; english: boolean; canAct: boolean; refresh: () => void };

const Row = ({ item, english, canAct, refresh, onCall }: RowProps) => {
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState('');
  const t = (en: string, ar: string) => english ? en : ar;
  const date = (at: string) => new Date(at).toLocaleString(english ? 'en-GB' : 'ar-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
  const { source, due, until, elapsed, days } = item;
  const label = {
    person: t('Added', 'اتضاف'),
    call: t('Confirmed conversation', 'محادثة مؤكدة'),
    listingQuestion: t('Question from client', 'سؤال من العميل'),
    deal: t('Deal agreed', 'اتفاق على صفقة'),
  }[source.kind];
  const status = until ? t('Snoozed until ', 'مؤجل لحد ') + date(until) : due ? t('Due now', 'مستحق دلوقتي') : t('Upcoming', 'لسه بدري');
  const act = async (action: 'snooze' | 'draft') => {
    setWorking(true);
    setNotice('');
    setDraft('');
    const changed = t('Check the latest record and try again.', 'حدّث البيانات وراجع السجل وجرب تاني.');
    try {
      if (action === 'snooze') {
        const until = new Date(Date.now() + 86_400_000).toISOString();
        const result = await callRoute<{ ok: boolean }>('/decisions/act', { key: item.key, action, version: item.version, until });
        if (result.ok) refresh();
        else setNotice(changed);
      } else {
        const result = await callRoute<Awaited<ReturnType<typeof monthlyDraft>>>('/decisions', { monthly: 'draft', personId: item.id, version: item.version });
        if (result.status === 'private') setDraft(result.text);
        else setNotice(result.status === 'blocked'
          ? t('No verified permission for home value updates. No draft prepared.', 'مفيش موافقة مؤكدة على تحديث أسعار العقارات. مفيش مسودة اتعملت.')
          : changed);
      }
    } catch {
      setNotice(changed);
    } finally {
      setWorking(false);
    }
  };
  return <div data-testid="nurture-row" style={{ borderTop: '1px solid #94a3b866', paddingBlock: 10, display: 'grid', gap: 6, minWidth: 0 }}>
    <div style={actions}>
      {onCall && <button type="button" style={button} data-testid="nurture-person" onClick={() => void open('person', item.id)}>
        <bdi>{item.name || t('Unnamed person', 'من غير اسم')}</bdi>
      </button>}
      {item.group === 'OWNER' ? t('Owner', 'مالك') : t('Past client', 'عميل قديم')} · <strong>{status}</strong>
    </div>
    <div style={actions}>
      {source.kind === 'person' ? t('No confirmed contact. Count from the date added.', 'مفيش تواصل مؤكد، بنحسب من يوم الإضافة.') : t('Last contact', 'آخر تواصل')}
      <button type="button" data-testid="nurture-source" style={button} onClick={() => void open(source.kind, source.id)}>{label} · {date(source.at)}</button>
      {t(elapsed === 1 ? '1 day ago' : `${elapsed} days ago`, `من ${elapsed} يوم`)}
    </div>
    <div data-testid="nurture-date">{t(days === 1 ? 'Follow up after 1 day' : `Follow up after ${days} days`, `نتابع بعد ${days} يوم`)} · <strong>{date(item.dueAt)}</strong></div>
    <div style={actions}>
      {onCall && <button type="button" style={button} data-testid="nurture-call" onClick={() => onCall(item.id)}>{t('Open call file', 'ملف المكالمة')}</button>}
      {due && !until && canAct && <>
        <button type="button" style={button} data-testid="nurture-snooze" disabled={working} onClick={() => void act('snooze')}>{t('Snooze for a day', 'أجّل يوم')}</button>
        <button type="button" style={button} data-testid="nurture-draft" disabled={working} onClick={() => void act('draft')}>{t('Check permission for a private draft', 'راجع الموافقة لمسودة خاصة')}</button>
      </>}
    </div>
    {notice && <div role="status">{notice}</div>}
    {draft && <div role="status">{t('Private draft · unsent', 'مسودة خاصة · متبعتتش')}<p><bdi>{draft}</bdi></p>
      <button type="button" style={button} onClick={() => setDraft('')}>{t('Discard', 'احذف المسودة')}</button></div>}
  </div>;
};

export const Nurture = ({ personId, onCall }: Controls & { personId?: string }) => {
  const [expanded, setExpanded] = useState(!!personId);
  const [result, setResult] = useState<Monthly>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    setFailed(false);
    setResult(undefined);
    void callRoute<Monthly>('/decisions', { monthly: 'list', personId }).then(
      (answer) => { if (!cancelled) setResult(answer); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [expanded, revision, personId]);

  const { en: english, dir: direction, t } = useOfficeLanguage();
  if (personId && result && !result.rows?.length) return null;
  const title = t('تواصل شهري', 'Monthly follow-up');
  return <div dir={direction} style={{ direction, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.6 }}>
    <div style={actions}>
      {personId ? <strong>{title}</strong> : <button type="button" style={button} data-testid="nurture-open" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{title}</button>}
      {expanded && <button type="button" style={button} data-testid="nurture-refresh" onClick={refresh}>{english ? 'Refresh' : 'تحديث'}</button>}
    </div>
    {expanded && <>
      {failed ? <div role="alert">{t('تعذر تحميل المتابعات', 'Could not load follow-ups')}</div> : !result ? <span role="status">…</span>
        : result.rows === null ? <div>{english ? 'You cannot view follow-ups.' : 'معندكش صلاحية تعرض المتابعات.'}</div>
        : result.rows.length === 0 ? <div>{english ? 'No owners or past clients.' : 'مفيش ملاك أو عملاء قدام.'}</div>
        : result.rows.map((item) => <Row key={item.id} item={item} english={english} canAct={result.canAct} refresh={refresh} onCall={onCall} />)}
    </>}
  </div>;
};
