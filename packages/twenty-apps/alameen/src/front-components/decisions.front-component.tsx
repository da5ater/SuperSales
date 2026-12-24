import { PageReview } from 'src/front-components/page-review';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, copyToClipboard, enqueueSnackbar, navigate } from 'twenty-sdk/front-component';

import { TrialSession } from 'src/front-components/trial-session';
import { ListingRepair } from 'src/front-components/listing-repair';
import { callRoute } from 'src/front-components/app-route';
import { DECISIONS_FRONT_COMPONENT } from 'src/ids';
import { dueText, moneyText } from 'src/decisions/display';
import { type Queue, type QueueEntry } from 'src/decisions/queue';
import { snoozeChoices } from 'src/decisions/snooze';

// The القرارات widget on اليوم: one ranked list of what the business is waiting on a person for.

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  row: { flexWrap: 'wrap', color: '#1f2937', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, background: '#fff' },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  main: { flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  muted: { fontSize: 12, color: '#6b7280' },
  late: { fontSize: 12, color: '#b91c1c' },
  actions: { flexWrap: 'wrap', display: 'flex', gap: 6, alignItems: 'center', position: 'relative' },
  button: { color: '#1f2937', padding: '4px 10px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', cursor: 'pointer', fontSize: 13 },
  primary: { padding: '4px 12px', borderRadius: 6, border: '1px solid #2563eb', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: 13 },
  menu: { display: 'flex', gap: 6, marginInlineStart: 4 },
} as const;

// A post's caption, for pasting into the Facebook groups by hand.
const onCopy = async (text: string) => {
  try {
    await copyToClipboard(text);
    enqueueSnackbar({ message: 'الكلام اتنسخ', variant: 'success' });
  } catch (error) {
    enqueueSnackbar({ message: `مقدرتش أنسخ: ${errorText(error)}`, variant: 'error' });
  }
};

const Row = ({ entry, now, busy, onAct, onEdit, refresh, setBusy, warn }: {
  entry: QueueEntry;
  now: Date;
  busy: boolean;
  setBusy: (key: string, busy: boolean) => void;
  warn: (entry: QueueEntry, message: string) => void;
  onAct: (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze', until?: Date) => void;
  refresh: () => void;
  onEdit: (entry: QueueEntry) => void;
}) => {
  const [editing, setEditing] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const money = moneyText(entry.money);
  const due = dueText(entry.dueAt, now);

  return (
    <div style={styles.row} data-testid={`decision-${entry.key}`}>
      {entry.type === 'listing.notReady' && <span aria-hidden="true">○</span>}
      <span style={styles.chip}>{entry.label}</span>
      <div style={styles.main}>
        <bdi style={{ overflowWrap: 'anywhere' }}>{entry.line}</bdi>
        {entry.module === 'vivia' && entry.type === 'listing.notReady' ? (
          <button type="button" style={{ ...styles.button, textAlign: 'right' }} disabled={busy || editing}
            data-testid={`decision-repair-${entry.recordId}`} onClick={() => setRepairing((open) => !open)}>
            {repairing ? 'اقفل المراجعة' : <><span>راجع الناقص</span> · {entry.detail}</>}
          </button>
        ) : entry.detail ? <span style={{ ...styles.muted, overflowWrap: 'anywhere' }}><bdi>{entry.detail}</bdi></span> : null}
      </div>
      <div style={{ ...styles.main, flex: '0 0 auto', alignItems: 'flex-end' }}>
        {money ? <span><bdi>{money}</bdi></span> : null}
        {due ? <span style={due === 'النهارده' ? styles.muted : styles.late}>{due}</span> : null}
      </div>
      <div style={styles.actions}>
        {entry.commentUrl ? <a href={entry.commentUrl} target="_blank" rel="noopener noreferrer">افتح التعليق ↗</a> : null}
        {entry.approveLabel ? <button type="button" style={styles.primary} disabled={busy || editing} onClick={() => onAct(entry, 'approve')}>{entry.approveLabel}</button> : null}
        {entry.copy ? <button type="button" style={styles.button} data-testid={`decision-copy-${entry.key}`} onClick={() => void onCopy(entry.copy!)}>انسخ الكلام</button> : null}
        {entry.open.subject === 'connection' ? <TrialSession account={entry.open.id === 'page' ? 'page' : 'vivia'} /> :
        <button type="button" style={styles.button} data-testid={`decision-edit-${entry.key}`} disabled={busy || editing} onClick={() => onEdit(entry)}>{entry.open.subject === 'pageComment' ? 'راجع التعليق' : entry.commentUrl ? 'راجع البوست' : 'تعديل'}</button>}
        <button type="button" style={styles.button} disabled={busy || editing} onClick={() => onAct(entry, 'skip')}>تخطي</button>
        <button type="button" style={styles.button} disabled={busy || editing} onClick={() => setSnoozing((open) => !open)}>أجّل</button>
        {snoozing ? (
          <span style={styles.menu}>
            {snoozeChoices(now).map(({ label }) => (
              // The time is worked out at the click: a menu left open for an hour would otherwise snooze to the past.
              <button key={label} type="button" style={styles.button} disabled={busy || editing} onClick={() => onAct(entry, 'snooze', snoozeChoices(new Date()).find((choice) => choice.label === label)?.until)}>
                {label}
              </button>
            ))}
          </span>
        ) : null}
      </div>
      {busy && <span role="status" style={styles.muted}>بنفّذ طلبك…</span>}
      {entry.commentUrl && entry.trialReply && <PageReview key={entry.version} id={entry.recordId} mapping={entry.trialReply} />}
      {repairing && <div style={{ flexBasis: '100%' }}><ListingRepair listingId={entry.recordId} refresh={refresh}
        onEditing={setEditing} onSaving={(saving) => setBusy(entry.key, saving)} onWarning={(message) => warn(entry, message)} /></div>}
    </div>
  );
};

const Decisions = () => {
  const [queue, setQueue] = useState<Queue | null>(null);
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
    setLoadFailed(false);
    try {
      const next = await callRoute<Queue>('/decisions', {});
      if (!Array.isArray(next?.items)) throw new Error('Missing decision list');
      if (request === latestLoad.current) setQueue(next);
    } catch {
      if (request === latestLoad.current) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onAct = async (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze', until?: Date) => {
    if (acting.current.has(entry.key)) return;
    acting.current.add(entry.key);
    setBusy(entry.key, true);
    try {
      const outcome = await callRoute<{ ok: boolean; reason?: string }>('/decisions/act', { key: entry.key, action, until: until?.toISOString(), version: entry.version });
      if (!outcome.ok) {
        warn(entry, outcome.reason ?? 'مقدرتش أنفذ القرار');
      } else {
        setQueue((current) => current && current.items.some((item) => item.key === entry.key)
          ? { items: current.items.filter((item) => item.key !== entry.key), total: current.total - 1 }
          : current);
      }
      await load();
    } catch {
      warn(entry, 'مقدرتش أتأكد من تنفيذ القرار. راجع القائمة قبل ما تحاول تاني.');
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
      warn(entry, 'مقدرتش أفتح السجل. راجع صلاحياتك وحاول تاني.');
    }
  };

  const now = new Date();

  return (
    <div style={styles.root} dir="rtl">
      {Object.entries(warnings).map(([key, warning]) => (
        <div key={key} role="alert" style={styles.late}>
          <bdi>{warning.line}</bdi> · {warning.message}{' '}
          <button type="button" style={styles.button} onClick={() => setWarnings((current) => {
            const next = { ...current };
            delete next[key];
            return next;
          })}>إخفاء التنبيه</button>
        </div>
      ))}
      {loadFailed && <div role="alert" style={styles.late}>
        {queue ? 'مقدرتش أحدّث القرارات. دي آخر نسخة.' : 'مقدرتش أحمّل القرارات.'}{' '}
        <button type="button" style={styles.button} onClick={() => void load()}>حاول تاني</button>
      </div>}
      {!loadFailed && queue === null ? <span style={styles.muted}>بحمّل القرارات...</span> : null}
      {queue !== null && queue.items.length === 0 ? <span style={styles.muted}>مفيش قرارات دلوقتي</span> : null}
      {queue?.items.map((entry) => (
        <Row key={entry.key} entry={entry} now={now} busy={busyKeys.has(entry.key)} onAct={onAct} onEdit={onEdit} refresh={load} setBusy={setBusy} warn={warn} />
      ))}
      {queue !== null && queue.total > queue.items.length ? <span style={styles.muted}>{`فيه ${queue.total - queue.items.length} قرار كمان`}</span> : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: DECISIONS_FRONT_COMPONENT,
  name: 'decisions-front-component',
  description: 'القرارات: the ranked queue of decisions from every module',
  component: Decisions,
});
