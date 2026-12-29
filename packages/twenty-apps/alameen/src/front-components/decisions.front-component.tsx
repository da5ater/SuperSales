import { decisionText, reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { Customer } from 'src/front-components/buyer-context.front-component';
import { columns } from 'src/decisions/board';
import { correction, isReminder, reasons } from 'src/decisions/reminders';
import { RunException, useTodayHealth } from 'src/front-components/today-health';
import { affects } from 'src/health/impact';
import type { JobHealth } from 'src/health/health';
import { listenToObject } from 'src/pulse/live';
import { PageReview } from 'src/front-components/page-review';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Nurture } from 'src/front-components/nurture';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, copyToClipboard, enqueueSnackbar, navigate } from 'twenty-sdk/front-component';

import { TrialSession } from 'src/front-components/trial-session';
import { ReleasePanel } from 'src/marketing/release-calendar';
import { FamilyIntake } from 'src/front-components/family-intake';
import { ListingRepair } from 'src/front-components/listing-repair';
import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { DECISIONS_FRONT_COMPONENT } from 'src/ids';
import { dueText, moneyText } from 'src/decisions/display';
import { type Queue, type QueueEntry } from 'src/decisions/queue';
import { snoozeChoices } from 'src/decisions/snooze';

// The القرارات widget on اليوم: one queue of what the business is waiting on a person for.

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  row: { flexWrap: 'wrap', color: '#1f2937', display: 'flex', alignItems: 'center', gap: 6, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, background: '#fff' },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  main: { flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  muted: { fontSize: 12, color: '#6b7280' },
  late: { fontSize: 12, color: '#b91c1c' },
  actions: { flexWrap: 'wrap', display: 'flex', gap: 6, alignItems: 'center', position: 'relative' },
  button: { color: '#1f2937', padding: '4px 10px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', cursor: 'pointer', fontSize: 13 },
  primary: { padding: '4px 12px', borderRadius: 6, border: '1px solid #2563eb', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: 13 },
  menu: { display: 'flex', flexWrap: 'wrap', gap: 6, marginInlineStart: 4 },
} as const;

const Row = ({ onCall, jobs, refreshHealth, editLock, entry, now, busy, onAct, onEdit, refresh, setBusy, warn }: {
  onCall: (id: string) => void;
  jobs: JobHealth[];
  refreshHealth: () => void;
  editLock: (key: string, editing: boolean) => void;
  entry: QueueEntry;
  now: Date;
  busy: boolean;
  setBusy: (key: string, busy: boolean) => void;
  warn: (entry: QueueEntry, message: string) => void;
  onAct: (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze' | 'correct', until?: Date, reason?: string) => void;
  refresh: () => void;
  onEdit: (entry: QueueEntry) => void;
}) => {
  const { t, en } = useOfficeLanguage();
  const onCopy = async (text: string) => {
    try {
      await copyToClipboard(text);
      enqueueSnackbar({ message: t('الكلام اتنسخ', 'Text copied'), variant: 'success' });
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أنسخ', 'Could not copy')}: ${errorText(error)}`, variant: 'error' });
    }
  };

  const [editing, setEditing] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [reason, setReason] = useState('');
  const reminder = isReminder(entry.key);
  const lock = useCallback((active: boolean) => {
    setEditing(active);
    editLock(entry.key, active);
  }, [editLock, entry.key]);
  const money = moneyText(entry.money);
  const due = dueText(entry.dueAt, now);

  return (
    <div style={styles.row} data-testid={`decision-${entry.key}`}>
      {entry.type === 'listing.notReady' && <span aria-hidden="true">○</span>}
      <span style={styles.chip}>{reportText(entry.label, en)}</span>
      <div style={styles.main}>
        <bdi style={{ overflowWrap: 'anywhere' }}>{decisionText(entry.line, en)}</bdi>
        {entry.module === 'vivia' && (entry.type === 'listing.notReady' || entry.type === 'listing.question') ? (
          <button type="button" style={{ ...styles.button, textAlign: 'start' }} disabled={busy || editing}
            data-testid={`decision-repair-${entry.recordId}`} onClick={() => setRepairing((open) => !open)}>
            {repairing ? t('اقفل المراجعة', 'Close review') : <><span>{entry.type === 'listing.question' ? t('راجع السؤال', 'Review question') : t('راجع الناقص', 'Review missing details')}</span> · <bdi>{entry.detail && decisionText(entry.detail, en)}</bdi></>}
          </button>
        ) : entry.detail ? <span style={{ ...styles.muted, overflowWrap: 'anywhere' }}><bdi>{decisionText(entry.detail, en)}</bdi></span> : null}
      </div>
      <div style={{ ...styles.main, flex: '0 0 auto', alignItems: 'flex-end' }}>
        {money ? <span><bdi>{reportText(money, en)}</bdi></span> : null}
        {due ? <span style={due === 'النهارده' ? styles.muted : styles.late}>{reportText(due, en)}</span> : null}
      </div>
      {entry.responseLine && <div style={{ ...styles.muted, flexBasis: '100%' }}>{decisionText(entry.responseLine, en)}</div>}
      {jobs.map((job) => <RunException key={job.lastRunId ?? job.key} job={job} refresh={refreshHealth} />)}
      <div data-testid="task-actions" style={styles.actions}>
        {entry.commentUrl ? <a href={entry.commentUrl} target="_blank" rel="noopener noreferrer">{t('افتح التعليق ↗', 'Open comment ↗')}</a> : null}
        {entry.approveLabel ? <button type="button" style={styles.primary} disabled={busy || editing} onClick={() => onAct(entry, 'approve')}>{reportText(entry.approveLabel, en)}</button> : null}
        {entry.copy ? <button type="button" style={styles.button} data-testid={`decision-copy-${entry.key}`} onClick={() => void onCopy(entry.copy!)}>{t('انسخ الكلام', 'Copy text')}</button> : null}
        {entry.open.subject === 'person' && <button type="button" style={styles.button} disabled={busy || editing}
          data-testid={'decision-call-' + entry.open.id} onClick={() => onCall(entry.open.id)}>{t('ملف المكالمة', 'Call details')}</button>}
        {entry.open.subject === 'connection' ? (
          entry.open.id === 'managed-page' ? <span>{t('افتح الاتصالات وجدّد توصيل الصفحة', 'Open Connections and reconnect the page')}</span> :
            <TrialSession account={entry.open.id === 'page' ? 'page' : 'vivia'} />
        ) :
        <button type="button" style={styles.button} data-testid={`decision-edit-${entry.key}`} disabled={busy || editing} onClick={() => onEdit(entry)}>{entry.open.subject === 'pageComment' ? t('راجع التعليق', 'Review comment') : entry.commentUrl ? t('راجع البوست', 'Review post') : t('تعديل', 'Edit')}</button>}
        <button type="button" style={styles.button} disabled={busy || editing} onClick={() => onAct(entry, 'skip')}>{t('تخطي', 'Skip')}</button>
        <button type="button" style={styles.button} disabled={busy || editing} onClick={() => setSnoozing((open) => !open)}>{t('أجّل', 'Snooze')}</button>
        {reminder && <button type="button" style={styles.button} disabled={busy} onClick={() => onAct(entry, 'correct')}>{reportText(correction, en)}</button>}
        {snoozing ? (
          <span style={styles.menu}>
            {reminder && reasons.map((choice) => <button type="button" key={choice} style={reason === choice ? styles.primary : styles.button}
              disabled={busy} onClick={() => setReason(choice)}>{reportText(choice, en)}</button>)}
            {(!reminder || reason) && snoozeChoices(now).map(({ label }) => (
              // The time is worked out at the click: a menu left open for an hour would otherwise snooze to the past.
              <button key={label} type="button" style={styles.button} disabled={busy || editing} onClick={() => onAct(entry, 'snooze', snoozeChoices(new Date()).find((choice) => choice.label === label)?.until, reason)}>
                {reportText(label, en)}
              </button>
            ))}
          </span>
        ) : null}
      </div>
      {busy && <span role="status" style={styles.muted}>{t('بنفّذ طلبك…', 'Working…')}</span>}
      {entry.commentUrl && entry.pageReview && <PageReview configured id={entry.recordId} mapping={entry.pageReview} version={entry.pageReview} />}
      {entry.commentUrl && entry.trialReply && <PageReview key={entry.trialReviewKey ?? entry.version} id={entry.recordId} mapping={entry.trialReply} version={entry.version} />}
      {repairing && <div style={{ flexBasis: '100%' }}><ListingRepair listingId={entry.open.id} refresh={refresh}
        repairKey={entry.type === 'listing.question' ? entry.key : undefined}
        onEditing={lock} onSaving={(saving) => setBusy(entry.key, saving)} onWarning={(message) => warn(entry, message)} /></div>}
    </div>
  );
};

const Decisions = () => {
  const { dir, t, en, locale } = useOfficeLanguage();
  const [caller, setCaller] = useState<string | null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const health = useTodayHealth();
  const [familyRefresh, setFamilyRefresh] = useState(0);
  const [ranked, setRanked] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);
  const [history, setHistory] = useState(false);
  const [at, setAt] = useState(new Date());
  const edits = useRef(new Set<string>());
  const [editing, setEditing] = useState(false);
  const editLock = useCallback((key: string, active: boolean) => {
    if (active) edits.current.add(key);
    else edits.current.delete(key);
    setEditing(edits.current.size > 0);
  }, []);
  const [loadFailed, setLoadFailed] = useState(false);
  const acting = useRef(new Set<string>());
  const latestLoad = useRef(0);
  const [warnings, setWarnings] = useState<Record<string, { line: string; message: string }>>({});
  const warn = (entry: QueueEntry, message: string) =>
    setWarnings((current) => ({ ...current, [entry.key]: { line: entry.line, message } }));
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());
  const setBusy = (key: string, busy: boolean) =>
    setBusyKeys((current) => {
      const next = new Set(current);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });

  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const next = await callRoute<Queue>('/decisions', {});
      if (!Array.isArray(next?.items)) throw new Error('Missing decision list');
      if (request === latestLoad.current) {
        setLoadFailed(false);
        setAt(new Date());
        setQueue((previous) => {
          const retained = previous?.items.filter((item) => edits.current.has(item.key) && !next.items.some((row) => row.key === item.key)) ?? [];
          return retained.length ? { ...next, items: [...next.items, ...retained] } : next;
        });
      }
    } catch {
      if (request === latestLoad.current) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let reading = false;
    let dirty = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Events during a slow read need one trailing read. Never let a sustained
    // stream start overlapping requests that keep invalidating one another.
    const refresh = () => {
      if (stopped) return;
      dirty = true;
      if (!reading && !timer) timer = setTimeout(read, 1200);
    };
    const read = async () => {
      timer = undefined;
      dirty = false;
      reading = true;
      await load();
      reading = false;
      if (dirty) refresh();
    };
    void read();
    const stop = listenToObject({
      url: apiUrl() + '/metadata', authorization: accessToken, refresh: refreshAccessToken,
      objectNames: ['call', 'decisionMark', 'listingQuestion'], onEvent: refresh, onConnected: refresh,
    });
    return () => { stopped = true; stop(); clearTimeout(timer); };
  }, [load]);

  const onAct = async (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze' | 'correct', until?: Date, reason?: string) => {
    if (acting.current.has(entry.key)) return;
    acting.current.add(entry.key);
    setBusy(entry.key, true);
    try {
      const outcome = await callRoute<{ ok: boolean; reason?: string }>('/decisions/act', { key: entry.key, action, reason, until: until?.toISOString(), version: entry.version });
      if (!outcome.ok) {
        warn(entry, outcome.reason ?? t('مقدرتش أنفذ القرار', 'Could not apply this decision'));
      } else {
        setQueue((current) => current && current.items.some((item) => item.key === entry.key)
          ? { ...current, items: current.items.filter((item) => item.key !== entry.key), total: current.total - 1 }
          : current);
      }
      await load();
    } catch {
      warn(entry, t('مقدرتش أتأكد من تنفيذ القرار. راجع القائمة قبل ما تحاول تاني.', 'Could not confirm the decision. Check the list before trying again.'));
      await load();
    } finally {
      acting.current.delete(entry.key);
      setBusy(entry.key, false);
    }
  };

  const onEdit = async (entry: QueueEntry) => {
    try {
      await navigate(AppPath.RecordShowPage, { objectNameSingular: entry.open.subject, objectRecordId: entry.open.id });
    } catch {
      warn(entry, t('مقدرتش أفتح السجل. راجع صلاحياتك وحاول تاني.', 'Could not open this record. Check your permissions and try again.'));
    }
  };

  const now = new Date();

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir}>
      {caller && <div data-testid="board-caller">
        <Customer key={caller} recordId={caller} onBoard={() => setCaller(null)} />
      </div>}
      <div style={{ display: caller ? 'none' : 'contents' }}>
      {Object.entries(warnings).map(([key, warning]) => (
        <div key={key} role="alert" style={styles.late}>
          <bdi>{decisionText(warning.line, en)}</bdi> · {reportText(warning.message, en)}{' '}
          <button type="button" style={styles.button} onClick={() => setWarnings((current) => {
            const next = { ...current };
            delete next[key];
            return next;
          })}>{t('إخفاء التنبيه', 'Dismiss warning')}</button>
        </div>
      ))}
      {loadFailed && <div role="alert" style={styles.late}>
        {queue ? t('مقدرتش أحدّث القرارات. دي آخر نسخة.', 'Could not refresh decisions. Showing the last saved list.') : t('مقدرتش أحمّل القرارات.', 'Could not load decisions.')}{' '}
        <button type="button" style={styles.button} onClick={() => { if (!queue) setLoadFailed(false); void load(); }}>{t('حاول تاني', 'Try again')}</button>
      </div>}
      {!loadFailed && queue === null ? <span style={styles.muted}>{t('بحمّل القرارات...', 'Loading decisions…')}</span> : null}
      <ReleasePanel view="today" refresh={familyRefresh} />
      <FamilyIntake refresh={familyRefresh} empty={queue?.items.length === 0} />
      {queue && <>
        <div style={styles.actions}>
          <button type="button" style={ranked ? styles.button : styles.primary} disabled={editing || !!busyKeys.size} onClick={() => setRanked(false)}>{t('لوحة', 'Board')}</button>
          <button type="button" data-testid="today-ranked" style={ranked ? styles.primary : styles.button} disabled={editing || !!busyKeys.size} onClick={() => setRanked(true)}>{t('قائمة بالأولوية', 'Priority list')}</button>
          <button type="button" data-testid={dueOnly ? 'today-clear-due' : 'today-due-only'} style={dueOnly ? styles.primary : styles.button} disabled={editing || !!busyKeys.size} onClick={() => setDueOnly(!dueOnly)}>{dueOnly ? t('إلغاء الفلتر', 'Clear filter') : t('المستحق دلوقتي بس', 'Due now only')}</button>
          <button type="button" style={styles.button} disabled={editing || !!busyKeys.size} onClick={() => { void load(); void health.refresh(); setFamilyRefresh((n) => n + 1); }}>{t('تحديث', 'Refresh')}</button>
          {queue.history?.length ? <button type="button" style={styles.button} onClick={() => setHistory(!history)}>{t('سجل التذكيرات', 'Reminder history')}</button> : null}
          <span style={styles.muted}>{dueOnly ? t('المستحق دلوقتي', 'Due now') : t('الكل', 'All')} {t('· آخر تحديث', '· Updated')} <bdi>{at.toLocaleTimeString(locale)}</bdi></span>
        </div>
        {!caller && <Nurture onCall={setCaller} />}
        {history && queue.history?.map((log) => <div style={styles.muted} key={log.key}><bdi>{decisionText(log.line, en)}</bdi> · {decisionText(log.note, en)} · <bdi>{new Date(log.at).toLocaleString(locale)}</bdi>{log.until && <>{t(' لحد ', ' until ')}<bdi>{new Date(log.until).toLocaleString(locale)}</bdi></>}</div>)}
        {health.failed && <span role="alert" style={styles.late}>{t('مقدرناش نتأكد من آخر تشغيل. حدّث الحالة.', 'Could not verify the latest run. Refresh the status.')}</span>}
        {health.jobs.filter((job) => !queue.items.some((item) => affects(job, item.type) && (!dueOnly || (item.dueAt && Date.parse(item.dueAt) <= now.getTime())))).map((job) =>
          <RunException key={job.lastRunId ?? job.key} job={job} refresh={health.refresh} />)}
        <div data-testid={ranked ? 'today-list' : 'today-board'} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' }}>
          {columns(queue.items, ranked, dueOnly, now).map((lane) => <div key={lane.title} style={{ flex: '1 1 270px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, background: '#f5f6f8', borderRadius: 10, padding: 8 }}>
            <strong style={{ color: '#334155', fontSize: 14 }}>{reportText(lane.title, en)} · {lane.items.length}</strong>
            {!lane.items.length && <span style={styles.muted}>{dueOnly ? t('مفيش حاجة مطابقة للفلتر', 'No items match this filter') : t('مفيش شغل مفتوح هنا', 'No open tasks here')}</span>}
            {lane.items.map((entry) => (
              <Row onCall={(id) => setCaller((active) => active ?? id)} key={isReminder(entry.key) ? entry.key + ':' + entry.version : entry.key} entry={entry} now={now} busy={busyKeys.has(entry.key)} onAct={onAct} onEdit={onEdit} refresh={load} setBusy={setBusy} warn={warn}
                editLock={editLock} jobs={health.jobs.filter((job) => affects(job, entry.type))} refreshHealth={health.refresh} />
            ))}
          </div>)}
        </div>
      </>}
      {queue !== null && queue.total > queue.items.length ? <span style={styles.muted}>{t('فيه ' + (queue.total - queue.items.length) + ' قرار كمان', queue.total - queue.items.length === 1 ? '1 more decision' : queue.total - queue.items.length + ' more decisions')}</span> : null}
      </div>
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: DECISIONS_FRONT_COMPONENT,
  name: 'decisions-front-component',
  description: 'القرارات: the ranked queue of decisions from every module',
  component: Decisions,
});
