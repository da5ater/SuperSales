import { useCallback, useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, enqueueSnackbar, navigate } from 'twenty-sdk/front-component';

import { DECISIONS_FRONT_COMPONENT } from 'src/ids';
import { dueText, moneyText } from 'src/decisions/display';
import { type Queue, type QueueEntry } from 'src/decisions/queue';
import { snoozeChoices } from 'src/decisions/snooze';

// The القرارات widget on اليوم: one ranked list of what the business is waiting on a person for.

const callRoute = async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
  const response = await fetch(`${process.env.TWENTY_API_URL ?? ''}/s${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json() as Promise<T>;
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const styles = {
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  row: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 8, background: '#fff' },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  muted: { fontSize: 12, color: '#6b7280' },
  late: { fontSize: 12, color: '#b91c1c' },
  actions: { display: 'flex', gap: 6, alignItems: 'center', position: 'relative' },
  button: { padding: '4px 10px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', cursor: 'pointer', fontSize: 13 },
  primary: { padding: '4px 12px', borderRadius: 6, border: '1px solid #2563eb', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: 13 },
  menu: { display: 'flex', gap: 6, marginInlineStart: 4 },
} as const;

const Row = ({ entry, now, busy, onAct, onEdit }: {
  entry: QueueEntry;
  now: Date;
  busy: boolean;
  onAct: (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze', until?: Date) => void;
  onEdit: (entry: QueueEntry) => void;
}) => {
  const [snoozing, setSnoozing] = useState(false);
  const money = moneyText(entry.money);
  const due = dueText(entry.dueAt, now);

  return (
    <div style={styles.row} data-testid={`decision-${entry.key}`}>
      <span style={styles.chip}>{entry.label}</span>
      <div style={styles.main}>
        <bdi>{entry.line}</bdi>
        {entry.detail ? <span style={styles.muted}><bdi>{entry.detail}</bdi></span> : null}
      </div>
      <div style={{ ...styles.main, flex: '0 0 auto', alignItems: 'flex-end' }}>
        {money ? <span><bdi>{money}</bdi></span> : null}
        {due ? <span style={due === 'النهارده' ? styles.muted : styles.late}>{due}</span> : null}
      </div>
      <div style={styles.actions}>
        {entry.approveLabel ? <button type="button" style={styles.primary} disabled={busy} onClick={() => onAct(entry, 'approve')}>{entry.approveLabel}</button> : null}
        <button type="button" style={styles.button} disabled={busy} onClick={() => onEdit(entry)}>تعديل</button>
        <button type="button" style={styles.button} disabled={busy} onClick={() => onAct(entry, 'skip')}>تخطي</button>
        <button type="button" style={styles.button} disabled={busy} onClick={() => setSnoozing((open) => !open)}>أجّل</button>
        {snoozing ? (
          <span style={styles.menu}>
            {snoozeChoices(new Date()).map((choice) => (
              <button key={choice.label} type="button" style={styles.button} disabled={busy} onClick={() => onAct(entry, 'snooze', choice.until)}>
                {choice.label}
              </button>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
};

const Decisions = () => {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setQueue(await callRoute<Queue>('/decisions', {}));
    } catch (error) {
      enqueueSnackbar({ message: `مقدرتش أحمل القرارات: ${errorText(error)}`, variant: 'error' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onAct = async (entry: QueueEntry, action: 'approve' | 'skip' | 'snooze', until?: Date) => {
    setBusyKey(entry.key);
    try {
      const outcome = await callRoute<{ ok: boolean; reason?: string }>('/decisions/act', { key: entry.key, action, until: until?.toISOString(), version: entry.version });
      if (!outcome.ok) enqueueSnackbar({ message: outcome.reason ?? 'مقدرتش أنفذ القرار', variant: 'warning' });
      // The row leaves at once; the reload brings back anything that took its place.
      setQueue((current) => (current ? { items: current.items.filter((item) => item.key !== entry.key), total: Math.max(0, current.total - 1) } : current));
      await load();
    } catch (error) {
      enqueueSnackbar({ message: `مقدرتش أنفذ القرار: ${errorText(error)}`, variant: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const onEdit = (entry: QueueEntry) => {
    void navigate(AppPath.RecordShowPage, { objectNameSingular: entry.open.subject, objectRecordId: entry.open.id });
  };

  const now = new Date();

  return (
    <div style={styles.root} dir="rtl">
      {queue === null ? <span style={styles.muted}>بحمّل القرارات...</span> : null}
      {queue !== null && queue.items.length === 0 ? <span style={styles.muted}>مفيش قرارات دلوقتي</span> : null}
      {queue?.items.map((entry) => (
        <Row key={entry.key} entry={entry} now={now} busy={busyKey === entry.key} onAct={onAct} onEdit={onEdit} />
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
