import { jobLastSuccess } from 'src/front-components/job-language';
import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useCallback, useEffect, useRef, useState } from 'react';

import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { jobState, type ModuleHealth, type JobHealth } from 'src/health/health';
import { impact } from 'src/health/impact';
import { listenToObject } from 'src/pulse/live';

export const useTodayHealth = () => {
  const [jobs, setJobs] = useState<JobHealth[]>([]);
  const [now, setNow] = useState(Date.now);
  const skew = useRef(0);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++generation.current;
    try {
      const result = await callRoute<{ modules: ModuleHealth[]; now: string }>('/health', {});
      if (ticket !== generation.current) return;
      skew.current = Date.parse(result.now) - Date.now();
      setNow(Date.now());
      setJobs(result.modules.flatMap((module) => module.jobs));
      setFailed(false);
    } catch {
      if (ticket === generation.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reload = () => {
      timer ??= setTimeout(() => { timer = undefined; void refresh(); }, 1500);
    };
    void refresh();
    const stop = listenToObject({
      url: apiUrl() + '/metadata', authorization: accessToken, refresh: refreshAccessToken,
      objectNames: ['jobRun', 'opsSwitch'], onConnected: reload, onEvent: reload,
    });
    const tick = setInterval(() => setNow(Date.now()), 15000);
    return () => { stop(); clearTimeout(timer); clearInterval(tick); };
  }, [refresh]);
  const exceptions = jobs.map((job) => ({ ...job, state: jobState(job, now + skew.current) }))
    .filter((job) => job.state === 'failing' || job.state === 'late' || job.state === 'paused');
  return { jobs: exceptions, failed, refresh };
};

export const RunException = ({ job, refresh }: { job: JobHealth; refresh: () => void }) => {
  const { dir, t, en, locale } = useOfficeLanguage();
  const [open, setOpen] = useState(false);
  return <div dir={dir} style={{ direction: dir, fontSize: 13, color: '#854d0e', background: '#fefce8', padding: 8, borderRadius: 6, overflowWrap: 'anywhere' }}>
    <strong>{reportText(job.label, en)} · {job.state === 'paused' ? t('موقوفة', 'Paused') : job.state === 'late' ? t('متأخرة', 'Late') : t('متعثرة', 'Failing')}</strong>
    <div>{reportText(impact(job), en)} · {jobLastSuccess(job, en, locale)}</div>
    {job.rowId && <button type="button" data-testid={'today-run-' + (job.lastRunId || job.rowId)} onClick={() => setOpen(!open)}>
      {open ? t('ارجع للكارت', 'Back to card') : t('تفاصيل شغل المساعد', 'Assistant activity details')}
    </button>}
    {open && <div data-testid={'today-event-' + (job.lastRunId || job.rowId)}>
      <bdi>{job.lastRunId || t('رقم التشغيل غير مسجّل', 'No run ID recorded')}</bdi> · <bdi>{job.lastRunAt && new Date(job.lastRunAt).toLocaleString(locale)}</bdi> · <bdi>{job.error ? reportText(job.error, en) : job.lastStatus && reportText(job.lastStatus, en)}</bdi>
      <div>{t('راجع شغل المساعد ← صحة الأقسام. بعد معالجة السبب اتأكد من نجاح التشغيل الجاي.', 'Open Assistant activity → Module health. After fixing the problem, check that the next run succeeds.')}</div>
      <button type="button" onClick={refresh}>{t('راجع الحالة تاني', 'Check status again')}</button>
    </div>}
  </div>;
};
