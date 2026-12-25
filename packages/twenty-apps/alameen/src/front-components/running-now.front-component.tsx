import { elapsed } from 'src/front-components/job-language';
import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { RUNNING_NOW_FRONT_COMPONENT } from 'src/ids';
import { listenToObject } from 'src/pulse/live';
import { canStop, cardState, type CardState, heartbeatAgeSeconds, isListed, type RunCard } from 'src/running/now';

// شغال دلوقتي on اليوم: every background job run going on now, with its step, progress and last heartbeat, and a
// stop button for a job that stops between its units. Live, with no polling: it hears Twenty's event stream for
// jobRun (every beat and step is a write) and reloads after events and on reconnect, at most once every
// RELOAD_EVERY_MS so a few running jobs cost one route call per 3 s per open tab, never one per write. An event
// on a run counts as its beat at once, before the reload: a live run never looks dead for the reload's wait. A
// one-second tick only ages the heartbeats, so a run that stops beating turns red on its own.

const RELOAD_EVERY_MS = 3000;

const COLORS: Record<CardState, { border: string; background: string }> = {
  running: { border: '#e5e5e5', background: '#fff' },
  stopping: { border: '#fcd34d', background: '#fffbeb' },
  dead: { border: '#f87171', background: '#fef2f2' },
  failed: { border: '#f87171', background: '#fef2f2' },
  stopped: { border: '#d1d5db', background: '#f3f4f6' },
};

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', gap: 10, overflowX: 'auto', boxSizing: 'border-box', width: '100%', alignItems: 'stretch' },
  card: { display: 'flex', flexDirection: 'column', gap: 4, flex: '0 0 220px', padding: 8, borderRadius: 8, borderWidth: 1, borderStyle: 'solid', textAlign: 'start' },
  title: { fontWeight: 600, fontSize: 14 },
  bar: { height: 6, borderRadius: 3, background: '#e5e7eb', overflow: 'hidden' },
  muted: { fontSize: 12, color: '#6b7280' },
  alert: { fontSize: 12, color: '#b91c1c', fontWeight: 600 },
  button: { alignSelf: 'flex-start', font: 'inherit', fontSize: 12, padding: '2px 10px', borderRadius: 6, border: '1px solid #dc2626', background: '#fff', color: '#dc2626', cursor: 'pointer' },
} as const;

const RunningNow = () => {
  const { dir, t, en, locale } = useOfficeLanguage();
  const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) : '');

  const [runs, setRuns] = useState<RunCard[] | null>(null);
  // The server's clock minus ours, so an age is measured against the clock that wrote the beats.
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // The stream is up and listening: verify waits for this instead of a sleep.
  const [live, setLive] = useState(false);
  const reload = useRef<() => void>(() => {});
  // When this tab last heard an event on each run, on this tab's clock.
  const [heard, setHeard] = useState<ReadonlyMap<string, number>>(new Map());

  // Reloads follow events, so a route that keeps failing would raise a snackbar per beat: one per streak.
  const failing = useRef(false);
  // Reloads can overlap when the route is slow; only the latest one started may set the cards, or an older answer
  // still saying RUNNING would show a finished run red once its last heard event ages out.
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    const loadStartedAt = Date.now();
    try {
      const answer = await callRoute<{ now: string; runs: RunCard[] }>('/running', {});
      if (loadId !== latestLoad.current) return;
      failing.current = false;
      // The answer holds every beat written before this load started, so an event heard before then says nothing
      // more; kept, the event of a write to a dead run (its creation, a stop request) would make it look alive.
      setHeard((current) => new Map([...current].filter(([, heardAt]) => heardAt >= loadStartedAt)));
      setSkew(Date.parse(answer.now) - Date.now());
      setRuns(answer.runs);
    } catch (error) {
      if (failing.current) return;
      failing.current = true;
      enqueueSnackbar({ message: `${t('مقدرتش أحمل اللي شغال', 'Could not load running jobs')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
    }
  }, [t]);
  reload.current = () => void load();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastReloadAt = 0;
    // A trailing throttle: a reload already waiting reads whatever happened before it runs; otherwise one starts
    // RELOAD_EVERY_MS after the last, so every event is followed by a reload that started after it.
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        lastReloadAt = Date.now();
        reload.current();
      }, Math.max(0, lastReloadAt + RELOAD_EVERY_MS - Date.now()));
    };
    const stop = listenToObject({
      url: `${apiUrl()}/metadata`,
      authorization: accessToken,
      refresh: refreshAccessToken,
      objectNames: ['jobRun'],
      onEvent: (event) => {
        setHeard((current) => new Map(current).set(event.recordId, Date.now()));
        soon();
      },
      // Also what happened while the stream was down.
      onConnected: () => {
        setLive(true);
        soon();
      },
    });
    const tick = setInterval(() => setNow(Date.now()), 1000);
    reload.current();
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      stop();
    };
  }, []);

  const askStop = async (run: RunCard) => {
    setRuns((current) => current?.map((item) => (item.id === run.id ? { ...item, stopRequestedAt: new Date().toISOString() } : item)) ?? current);
    try {
      const answer = await callRoute<{ ok: boolean; reason?: string }>('/running/stop', { id: run.id, runId: run.runId });
      if (!answer.ok) {
        enqueueSnackbar({ message: answer.reason ? reportText(answer.reason, en) : t('مقدرتش أوقفها', 'Could not stop the job'), variant: 'warning' });
        reload.current();
      }
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أوقفها', 'Could not stop the job')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      reload.current();
    }
  };

  const at = now + skew;
  const shown = runs?.filter((run) => isListed(run, at)) ?? null;

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid={live ? 'running-now-live' : 'running-now'}>
      {shown === null ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {shown?.length === 0 ? <span style={styles.muted} data-testid="running-now-empty">{t('مفيش حاجة شغالة دلوقتي', 'No jobs running right now')}</span> : null}
      {shown?.map((run) => {
        // The newer of the beat the route read and the last event heard on this run.
        const beat = Math.max(Date.parse(run.heartbeatAt ?? '') || 0, (heard.get(run.id) ?? 0) + skew);
        const card = { ...run, heartbeatAt: beat ? new Date(beat).toISOString() : null };
        const state = cardState(card, at);
        const stoppedBy = run.stopRequestedBy?.startsWith('مفتاح: ') ? reportText(run.stopRequestedBy, en) : run.stopRequestedBy;
        const age = elapsed(heartbeatAgeSeconds(card, at), en);
        return (
          <div key={run.id} style={{ ...styles.card, borderColor: COLORS[state].border, background: COLORS[state].background }} data-testid={`running-${run.id}-${state}`}>
            <span style={styles.title}>{reportText(run.label, en)}</span>
            {run.step ? <span style={styles.muted}><bdi>{reportText(run.step, en)}</bdi></span> : null}
            {run.progress !== null && run.status === 'RUNNING' ? (
              <div style={styles.bar}>
                <div style={{ width: `${run.progress}%`, height: '100%', background: '#2563eb' }} />
              </div>
            ) : null}
            {state === 'dead' ? <span style={styles.alert}>{t('مش بيرد', 'Unresponsive')}</span> : null}
            {state === 'failed' ? <span style={styles.alert}>{t('وقع', 'Failed')}{run.error ? <>: <bdi>{reportText(run.error, en)}</bdi></> : null}</span> : null}
            {state === 'stopped' ? <span style={styles.muted}>{t('اتوقف', 'Stopped')}{stoppedBy ? <> {t('بطلب', 'at the request of')} <bdi>{stoppedBy}</bdi></> : null}</span> : null}
            {run.status === 'RUNNING' ? <span style={styles.muted}>{t('آخر نبضة من ' + age, 'Last heartbeat ' + age + ' ago')}</span> : null}
            <span style={styles.muted}>{t('بدأ', 'Started')} <bdi>{clock(run.startedAt)}</bdi></span>
            {state === 'stopping' ? (
              <span style={styles.muted} data-testid={`running-stopping-${run.id}`}>
                {t('بيوقف…', 'Stopping…')}{stoppedBy ? <> {t('(طلبه', '(requested by')} <bdi>{stoppedBy}</bdi>)</> : null}
              </span>
            ) : null}
            {canStop(card, at) ? (
              <button type="button" style={styles.button} data-testid={`running-stop-${run.id}`} onClick={() => void askStop(run)}>
                {t('أوقف', 'Stop')}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: RUNNING_NOW_FRONT_COMPONENT,
  name: 'running-now-front-component',
  description: 'شغال دلوقتي: background job runs going on now, with a stop button',
  component: RunningNow,
});
