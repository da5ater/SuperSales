import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { TODAY_QUOTA_FRONT_COMPONENT } from 'src/ids';
import { type MonthlyTarget, type QuotaStep } from 'src/jobs/monthly-target';

// حصة النهارده on اليوم (#74): how far this month is from its target, and today's share of the decided and
// booked calls the target needs, next to how many today has. It reads the same route as الهدف الشهري on الفلوس,
// so the two can't disagree. Loads once; the numbers are as fresh as the page.

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 14 },
} as const;

// "done من needed", or done alone while the plan has no history to work the need out from.
const Row = ({ id, label, step }: { id: string; label: string; step: QuotaStep }) => {
  const { t } = useOfficeLanguage();
  return (
    <div style={styles.row} data-testid={`today-quota-${id}`}>
      <span>{label}</span>
      <span>{step.needed === null ? step.done : t(`${step.done} من ${step.needed}`, `${step.done} of ${step.needed}`)}</span>
    </div>
  );
};

const Quota = ({ report }: { report: MonthlyTarget }) => {
  const { t } = useOfficeLanguage();
  const { quota } = report;
  const egp = (value: number) => `${Math.round(value).toLocaleString('en-US')} ${t('ج', 'EGP')}`;
  const days = (count: number) => (count === 1 ? t('يوم واحد', '1 day') : count === 2 ? t('يومين', '2 days') : t(count <= 10 ? `${count} أيام` : `${count} يوم`, `${count} days`));

  const pace = (behind: number) => {
    if (Math.round(behind) === 0) return t('ماشيين على الخطة بالظبط', 'Exactly on track');
    return behind > 0 ? t(`ورا الخطة بـ ${egp(behind)}`, `Behind by ${egp(behind)}`) : t(`قدام الخطة بـ ${egp(-behind)}`, `Ahead by ${egp(-behind)}`);
  };

  const noHistory = quota.decided.needed === null || quota.booked.needed === null;
  return (
    <>
      <div data-testid="today-quota-headline">
        {quota.gap === null || quota.behind === null ? (
          <>
            <span style={styles.headline}>{t('مفيش هدف شهري', 'No monthly target')}</span>
            <div style={styles.muted}>
              {report.targetInvalid ? t('الهدف الشهري مكتوب غلط، اكتبه رقم بالجنيه', 'Enter the monthly target as a number in EGP') : t('من غير هدف مفيش حصة لليوم', 'Set a monthly target to calculate a daily quota')}{t('. حطه في إعدادات التطبيق: MONTHLY_TARGET', '. Set MONTHLY_TARGET in app settings.')}
            </div>
          </>
        ) : (
          <>
            <span style={styles.headline}>{quota.gap > 0 ? t(`ناقص ${egp(quota.gap)} على هدف الشهر`, `${egp(quota.gap)} left to reach the monthly target`) : t('وصلنا هدف الشهر', 'Monthly target reached')}</span>
            <div style={styles.muted}>
              {pace(quota.behind)}{t('، فاضل', '.')} {days(quota.daysLeft)} {t('بالنهارده', 'left including today')}
            </div>
          </>
        )}
      </div>
      <Row id="decided" label={t('مكالمات تتحسم النهارده', 'Calls to decide today')} step={quota.decided} />
      <Row id="booked" label={t('مواعيد تتحجز النهارده', 'Appointments to book today')} step={quota.booked} />
      {quota.gap !== null && noHistory ? <span style={styles.muted}>{t('الحصة محتاجة صفقات ومكالمات متسجلة قبل كده عشان تتحسب', 'Record deals and calls to calculate the daily quota')}</span> : null}
    </>
  );
};

const TodayQuotaWidget = () => {
  const { dir, t } = useOfficeLanguage();
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<MonthlyTarget | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ report: MonthlyTarget | null }>('/monthly-target', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `${t('مقدرتش أحمل حصة النهارده', 'Could not load today’s quota')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, [t]);

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="today-quota">
      {report === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {report === null ? <span style={styles.muted}>{t('حصة النهارده مش متاحة ليك', 'You do not have access to today’s quota')}</span> : null}
      {report === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل حصة النهارده، جرب تعمل refresh', 'Could not load today’s quota. Refresh the page.')}</span> : null}
      {typeof report === 'object' && report !== null ? <Quota report={report} /> : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: TODAY_QUOTA_FRONT_COMPONENT,
  name: 'today-quota-front-component',
  description: 'حصة النهارده: the gap to this month\'s target, and today\'s share of the calls it takes, on اليوم',
  component: TodayQuotaWidget,
});
