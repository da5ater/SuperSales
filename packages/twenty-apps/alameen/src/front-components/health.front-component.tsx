import { elapsed, jobLastSuccess } from 'src/front-components/job-language';
import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { impact } from 'src/health/impact';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { type HealthState, type JobHealth, type ModuleHealth, restate, type SwitchHealth } from 'src/health/health';
import { HEALTH_FRONT_COMPONENT } from 'src/ids';
import { listenToObject } from 'src/pulse/live';

// صحة الأقسام on اليوم: one card per module, with whether it ran lately and its kill switches. Live, with no
// polling: it hears Twenty's event stream for jobRun and opsSwitch and reloads after events and on reconnect, at
// most once every RELOAD_EVERY_MS. An event is never read as a run: only the reload's answer says what ran. A
// one-minute tick only turns a quiet job late.

const RELOAD_EVERY_MS = 3000;
const TICK_MS = 60_000;

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', gap: 10, flexWrap: 'wrap', boxSizing: 'border-box', width: '100%' },
  card: { color: '#1f2937', display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 240px', maxWidth: 360, padding: 8, borderRadius: 8, border: '1px solid #e5e5e5', background: '#fff', textAlign: 'start' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontWeight: 600, fontSize: 14 },
  chip: { fontSize: 12, padding: '1px 8px', borderRadius: 10, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  alert: { fontSize: 12, color: '#b91c1c' },
  row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  button: { color: '#1f2937', font: 'inherit', fontSize: 12, padding: '2px 10px', borderRadius: 6, border: '1px solid #9ca3af', background: '#fff', cursor: 'pointer' },
  danger: { font: 'inherit', fontSize: 12, padding: '2px 10px', borderRadius: 6, border: '1px solid #dc2626', background: '#dc2626', color: '#fff', cursor: 'pointer' },
} as const;

const Health = () => {
  const { dir, t, en, locale } = useOfficeLanguage();
  const chips: Record<HealthState, { text: string; color: string; background: string }> = {
    ok: { text: t('سليم', 'Healthy'), color: '#166534', background: '#dcfce7' },
    late: { text: t('متأخر', 'Late'), color: '#92400e', background: '#fef3c7' },
    failing: { text: t('واقع', 'Failing'), color: '#991b1b', background: '#fee2e2' },
    paused: { text: t('موقوف', 'Paused'), color: '#374151', background: '#e5e7eb' },
    unknown: { text: t('مش معروف', 'Unknown'), color: '#4b5563', background: '#f3f4f6' },
  };

  const [modules, setModules] = useState<ModuleHealth[] | null>(null);
  // The server's clock minus ours, so a job's age is measured against the clock that wrote its runs.
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // The stream is up and listening: verify waits for this instead of a sleep.
  const [live, setLive] = useState(false);
  // The switch whose off is waiting for the person's confirm, as `module.key`.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canFlip, setCanFlip] = useState(false);
  const reload = useRef<() => void>(() => {});
  const failing = useRef(false);
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    try {
      const answer = await callRoute<{ now: string; modules: ModuleHealth[]; canFlip: boolean }>('/health', {});
      if (loadId !== latestLoad.current) return;
      failing.current = false;
      setSkew(Date.parse(answer.now) - Date.now());
      setModules(answer.modules);
      setCanFlip(answer.canFlip === true);
    } catch (error) {
      if (failing.current) return;
      failing.current = true;
      enqueueSnackbar({ message: `${t('مقدرتش أحمل صحة الأقسام', 'Could not load module health')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
    }
  }, [t]);
  reload.current = () => void load();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastReloadAt = 0;
    // A trailing throttle, as on شغال دلوقتي: every event is followed by a reload that started after it.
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
      objectNames: ['jobRun', 'opsSwitch'],
      onEvent: soon,
      onConnected: () => {
        setLive(true);
        soon();
      },
    });
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    reload.current();
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      stop();
    };
  }, []);

  const flip = async (module: ModuleHealth, item: SwitchHealth, off: boolean) => {
    setConfirming(null);
    setBusy(true);
    try {
      const answer = await callRoute<{ ok: boolean; reason?: string }>('/switches/set', { module: module.module, key: item.key, off, version: item.version });
      if (!answer.ok) enqueueSnackbar({ message: answer.reason ? reportText(answer.reason, en) : t('مقدرتش أغيّر المفتاح', 'Could not change the switch'), variant: 'warning' });
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أغيّر المفتاح', 'Could not change the switch')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
    } finally {
      setBusy(false);
      reload.current();
    }
  };

  const at = now + skew;
  const ago = (iso: string) => elapsed(Math.max(0, Math.floor((at - Date.parse(iso)) / 1000)), en);

  const jobLine = (job: JobHealth) =>
    job.state === 'unknown'
      ? t('لسه مبتبلغش', 'No reports yet')
      : [
          job.state === 'paused' ? t('موقوفة', 'Paused') : null,
          job.lastFinishedAt ? t(`آخر تشغيلة من ${ago(job.lastFinishedAt)}`, `Last run ${ago(job.lastFinishedAt)} ago`) : t('لسه مخلصتش تشغيلة', 'No completed runs yet'),
          job.state === 'failing' && job.lastStatus === 'RUNNING' ? t('مش بترد', 'Unresponsive') : null,
        ]
          .filter(Boolean)
          .join(t('، ', ', '));

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid={live ? 'health-live' : 'health'}>
      {modules === null ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {modules?.map((stale) => {
        const module = restate(stale, at);
        return (
          <div key={module.module} style={styles.card} data-testid={`health-module-${module.module}`}>
            <div style={styles.head}>
              <span style={styles.title}>{reportText(module.label, en)}</span>
              <span aria-hidden="true">{{ ok: '✓', late: '◷', failing: '⚠', paused: 'Ⅱ', unknown: '?' }[module.state]}</span>
              <span style={{ ...styles.chip, color: chips[module.state].color, background: chips[module.state].background }} data-testid={`health-state-${module.module}`}>
                {chips[module.state].text}
              </span>
            </div>
            {module.jobs.map((job) => (
              <div key={job.key} style={styles.muted} data-testid={`health-job-${module.module}.${job.key}-${job.state}`}>
                {reportText(job.label, en)}: {jobLine(job)} · {jobLastSuccess(job, en, locale)}
                {job.state !== 'ok' && <span> · {reportText(impact(job), en)}</span>}
                {job.lastRunId && <bdi> · {job.lastRunId}</bdi>}
                {job.error ? <span style={styles.alert}> {t('وقعت:', 'Failed:')} <bdi>{reportText(job.error, en)}</bdi></span> : null}
              </div>
            ))}
            {module.switches.map((item) => {
              const ref = `${module.module}.${item.key}`;
              return (
                <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={styles.row}>
                    <span style={{ fontSize: 13 }}>{reportText(item.label, en)}</span>
                    {canFlip ? (
                      <button
                        type="button"
                        disabled={busy}
                        style={{ ...styles.button, ...(item.off ? { color: '#991b1b', borderColor: '#f87171' } : { color: '#166534', borderColor: '#4ade80' }) }}
                        data-testid={`switch-${ref}`}
                        onClick={() => (item.off ? void flip(module, item, false) : setConfirming(ref))}
                      >
                        {item.off ? t('موقوف', 'Paused') : t('شغّال', 'On')}
                      </button>
                    ) : (
                      <span style={{ fontSize: 13, color: item.off ? '#991b1b' : '#166534' }} data-testid={`switch-state-${ref}`}>
                        {item.off ? t('موقوف', 'Paused') : t('شغّال', 'On')}
                      </span>
                    )}
                  </div>
                  {item.changedAt ? (
                    <span style={styles.muted}>
                      {item.off ? t('وقفه', 'Paused by') : t('رجّعه', 'Resumed by')} <bdi>{item.changedBy ?? t('حد', 'someone')}</bdi> {t(`من ${ago(item.changedAt)}`, `${ago(item.changedAt)} ago`)}
                    </span>
                  ) : null}
                  {confirming === ref ? (
                    <div style={{ ...styles.row, padding: 6, borderRadius: 6, background: '#fef2f2' }}>
                      <span style={{ fontSize: 12 }}>{t('هيقف', 'Pause')} {reportText(item.label, en)} {t('ومش هيشتغل لحد ما ترجعه', 'until you turn it back on?')}</span>
                      <button type="button" style={styles.danger} data-testid="switch-confirm" onClick={() => void flip(module, item, true)}>
                        {t('وقّفه', 'Pause')}
                      </button>
                      <button type="button" style={styles.button} onClick={() => setConfirming(null)}>
                        {t('لأ', 'Cancel')}
                      </button>
                    </div>
                  ) : null}
                  <span style={styles.muted}>
                    {canFlip ? t('لما يقف: اللي بيقف في النص بيقف على طول، والباقي بيكمل التشغيلة اللي هو فيها', 'Jobs that can stop midway stop immediately. Other jobs finish their current run.') : t('المفاتيح دي لصاحب الحساب بس', 'Only the account owner can change these switches')}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: HEALTH_FRONT_COMPONENT,
  name: 'health-front-component',
  description: 'صحة الأقسام: whether each module ran lately, and its kill switches',
  component: Health,
});
