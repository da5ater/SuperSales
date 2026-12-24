import { useCallback, useEffect, useRef, useState } from 'react';

import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { type ModuleHealth, type JobHealth } from 'src/health/health';
import { impact, successTime } from 'src/health/impact';
import { listenToObject } from 'src/pulse/live';

export const useTodayHealth = () => {
  const [jobs, setJobs] = useState<JobHealth[]>([]);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++generation.current;
    try {
      const result = await callRoute<{ modules: ModuleHealth[] }>('/health', {});
      if (ticket !== generation.current) return;
      setJobs(result.modules.flatMap((module) => module.jobs.filter((job) => job.state === 'failing' || job.state === 'late' || job.state === 'paused')));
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
    return () => { stop(); clearTimeout(timer); };
  }, [refresh]);
  return { jobs, failed, refresh };
};

export const RunException = ({ job, refresh }: { job: JobHealth; refresh: () => void }) => {
  const [open, setOpen] = useState(false);
  return <div style={{ fontSize: 13, color: '#854d0e', background: '#fefce8', padding: 8, borderRadius: 6, overflowWrap: 'anywhere' }}>
    <strong>{job.label} · {job.state === 'paused' ? 'موقوفة' : job.state === 'late' ? 'متأخرة' : 'متعثرة'}</strong>
    <div>{impact(job)} · {successTime(job)}</div>
    {job.lastRunId && <button type="button" data-testid={'today-run-' + job.lastRunId} onClick={() => setOpen(!open)}>
      {open ? 'ارجع للكارت' : 'تفاصيل شغل المساعد'}
    </button>}
    {open && <div data-testid={'today-event-' + job.lastRunId}>
      <bdi>{job.lastRunId}</bdi> · <bdi>{job.lastFinishedAt ?? job.lastBeatAt}</bdi> · <bdi>{job.error || job.lastStatus}</bdi>
      <div>راجع شغل المساعد ← صحة الأقسام. بعد معالجة السبب اتأكد من نجاح التشغيل الجاي.</div>
      <button type="button" onClick={refresh}>راجع الحالة تاني</button>
    </div>}
  </div>;
};
