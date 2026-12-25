import type { JobHealth } from 'src/health/health';
import { successTime } from 'src/health/impact';
import { ageText } from 'src/running/now';

export const elapsed = (seconds: number, en: boolean) => {
  if (!en) return ageText(seconds);
  if (seconds < 120) return seconds + ' sec';
  if (seconds < 7200) return Math.floor(seconds / 60) + ' min';
  return Math.floor(seconds / 3600) + ' hr';
};

export const jobLastSuccess = (job: JobHealth, en: boolean, locale: string) => {
  if (!en) return successTime(job);
  return job.lastSuccessAt
    ? 'Last success ' + new Date(job.lastSuccessAt).toLocaleString(locale, { timeZone: 'Africa/Cairo' })
    : 'No successful run recorded';
};
