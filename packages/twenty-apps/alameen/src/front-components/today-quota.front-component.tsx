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
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 14 },
} as const;

const egp = (value: number) => `${Math.round(value).toLocaleString('en-US')} ج`;

// "done من needed", or done alone while the plan has no history to work the need out from.
const progress = (step: QuotaStep) => (step.needed === null ? String(step.done) : `${step.done} من ${step.needed}`);

const Row = ({ id, label, step }: { id: string; label: string; step: QuotaStep }) => (
  <div style={styles.row} data-testid={`today-quota-${id}`}>
    <span>{label}</span>
    <span>{progress(step)}</span>
  </div>
);

// Arabic counts: يوم for 1 and 11 up, يومين for 2, أيام for 3 to 10.
const days = (count: number) => (count === 1 ? 'يوم واحد' : count === 2 ? 'يومين' : count <= 10 ? `${count} أيام` : `${count} يوم`);

const pace = (behind: number) => {
  if (Math.round(behind) === 0) return 'ماشيين على الخطة بالظبط';
  return behind > 0 ? `ورا الخطة بـ ${egp(behind)}` : `قدام الخطة بـ ${egp(-behind)}`;
};

const Quota = ({ report }: { report: MonthlyTarget }) => {
  const { quota } = report;
  const noHistory = quota.decided.needed === null || quota.booked.needed === null;
  return (
    <>
      <div data-testid="today-quota-headline">
        {quota.gap === null || quota.behind === null ? (
          <>
            <span style={styles.headline}>مفيش هدف شهري</span>
            <div style={styles.muted}>
              {report.targetInvalid ? 'الهدف الشهري مكتوب غلط، اكتبه رقم بالجنيه' : 'من غير هدف مفيش حصة لليوم'}. حطه في إعدادات التطبيق: MONTHLY_TARGET
            </div>
          </>
        ) : (
          <>
            <span style={styles.headline}>{quota.gap > 0 ? `ناقص ${egp(quota.gap)} على هدف الشهر` : 'وصلنا هدف الشهر'}</span>
            <div style={styles.muted}>
              {pace(quota.behind)}، فاضل {days(quota.daysLeft)} بالنهارده
            </div>
          </>
        )}
      </div>
      <Row id="decided" label="مكالمات تتحسم النهارده" step={quota.decided} />
      <Row id="booked" label="مواعيد تتحجز النهارده" step={quota.booked} />
      {quota.gap !== null && noHistory ? <span style={styles.muted}>الحصة محتاجة صفقات ومكالمات متسجلة قبل كده عشان تتحسب</span> : null}
    </>
  );
};

const TodayQuotaWidget = () => {
  // undefined while loading; null when the caller's role may not read what is counted; 'failed' when the load broke
  const [report, setReport] = useState<MonthlyTarget | null | undefined | 'failed'>(undefined);

  useEffect(() => {
    callRoute<{ report: MonthlyTarget | null }>('/monthly-target', {})
      .then((answer) => setReport(answer.report))
      .catch((error: unknown) => {
        setReport('failed');
        enqueueSnackbar({ message: `مقدرتش أحمل حصة النهارده: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
      });
  }, []);

  return (
    <div style={styles.root} dir="rtl" data-testid="today-quota">
      {report === undefined ? <span style={styles.muted}>بحمّل...</span> : null}
      {report === null ? <span style={styles.muted}>حصة النهارده مش متاحة ليك</span> : null}
      {report === 'failed' ? <span style={styles.muted}>مقدرتش أحمل حصة النهارده، جرب تعمل refresh</span> : null}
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
