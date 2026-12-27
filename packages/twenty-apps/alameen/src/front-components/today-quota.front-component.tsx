import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { SourcingAction } from 'src/front-components/inventory-gap';
import { type InventoryGap } from 'src/jobs/inventory-gap';
import { callRoute } from 'src/front-components/app-route';
import { TODAY_QUOTA_FRONT_COMPONENT } from 'src/ids';
import { type MonthlyTarget } from 'src/jobs/monthly-target';

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, overflowWrap: 'anywhere', boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 14 },
} as const;

const Quota = ({ report, inventoryGap }: { report: MonthlyTarget; inventoryGap?: InventoryGap | null }) => {
  const { t } = useOfficeLanguage();
  const { quota, worksheet, target } = report;
  const { actual, daily, done, raw } = worksheet;
  const units = (value: number) => worksheet.mode === 'cash'
    ? `${value.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${t('ج', 'EGP')}`
    : t(
        value === 1 ? 'صفقة واحدة' : value === 2 ? 'صفقتين' : `${value} ${value % 100 >= 3 && value % 100 <= 10 ? 'صفقات' : 'صفقة'}`,
        value === 1 ? '1 deal' : `${value} deals`,
      );
  const days = quota.daysLeft;
  const remaining = t(
    days === 1 ? 'النهارده آخر يوم' : days === 2 ? 'فاضل يومين بالنهارده' : `فاضل ${days} ${days <= 10 ? 'أيام' : 'يوم'} بالنهارده`,
    days === 1 ? '1 day left including today' : `${days} days left including today`,
  );
  const [open, setOpen] = useState(false);
  if (report.uncertain && worksheet.mode === 'cash' && target !== null) return (
    <div data-testid="today-quota-headline">
      <strong>{t('التحصيل المؤكد بس', 'Confirmed collections only')} <bdi>{actual ? units(actual) : t('غير مؤكد', 'Unconfirmed')}</bdi> {t('من', 'of')} <bdi>{units(target)}</bdi></strong>
      <div>{t('هنحسب الباقي والحصة اليومية بعد المراجعة.', 'The gap and daily quota are unavailable until review.')}</div>
      <div>{remaining}</div>
    </div>
  );
  if (quota.gap === null || target === null || !raw) return (
    <div data-testid="today-quota-headline">
      <span style={styles.headline}>{report.targetInvalid ? t('راجع صيغة الهدف والافتراضات', 'Check the target and assumption format') : t('مفيش هدف شهري', 'No monthly target')}</span>
      <div>{t('حدد الهدف من', 'Set the target in')}{' '}
        <a href="/settings/applications#installed" target="_blank" rel="noopener noreferrer">{t('التطبيقات', 'Applications')}</a>
        {' · '}{t('مثبت ← عقارات الأمين ← الإعدادات ←', 'Installed → Al-Amin Real Estate → Settings →')} <bdi>MONTHLY_TARGET</bdi>
      </div>
    </div>
  );
  const met = quota.gap === 0;
  return (
    <>
      <div data-testid="today-quota-headline">
        <span style={styles.headline}>{met ? t('وصلنا هدف الشهر', 'Monthly target reached') : t(`ناقص ${units(quota.gap)} على هدف الشهر`, `${units(quota.gap)} left to reach the monthly target`)}</span>
        <div>
          {worksheet.mode === 'cash' ? t('إجمالي العمولة المحصّلة', 'Gross commission collected') : t('صفقات خلصت', 'Closed deals')}
          {' '}<bdi>{units(actual)}</bdi> {t('من', 'of')} <bdi>{units(target)}</bdi>
          {' · '}{remaining} {t('بتوقيت القاهرة', 'in Cairo')}
        </div>
      </div>
      {!met && inventoryGap && <SourcingAction gap={inventoryGap} today />}
      <div style={{ ...styles.row, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" data-testid="today-quota-daily" aria-expanded={open} onClick={() => setOpen(!open)}
          style={{ font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, padding: 6, minHeight: 40, cursor: 'pointer' }}>
          {open ? '−' : '+'} {t('محاولات النهارده', 'Attempts today')} · {daily}
        </button>
        {!met && <a data-testid="today-quota-action" href="/objects/people" target="_blank" rel="noopener noreferrer">
          {t('اختار مشتري من الناس', 'Choose a buyer in People')}
        </a>}
      </div>
      {open && <div data-testid="today-quota-daily-detail">
        {t('بنقسم المحاولات المطلوبة على الأيام الباقية وبنقرّب لفوق مرة واحدة.', 'Divide required attempts by remaining days and round up once.')}
        {' '}<bdi dir="ltr">{raw.attempts.toLocaleString('en-US', { maximumFractionDigits: 6 })} ÷ {quota.daysLeft}</bdi>
        <div>{t('راجع خطوات الحساب في الفلوس ← الهدف الشهري.', 'See Money → Monthly target for the calculation steps.')}</div>
      </div>}
      {worksheet.mode === 'cash' && quota.behind !== null && <div>
        {quota.behind > 0 ? t('ورا الخطة بـ', 'Behind pace by') : t('قدام الخطة بـ', 'Ahead of pace by')} {units(Math.abs(quota.behind))}
      </div>}
      <div>{t('محاولات مشتري متسجلة النهارده', 'Buyer attempts logged today')} · {done ?? t('غير معروف', 'Unknown')}</div>
      <div style={styles.row} data-testid="today-quota-booked">
        <span>{t('مكالمات بحجز النهارده', 'Calls with a booking today')}</span><span>{quota.booked.done}</span>
      </div>
      <div style={styles.row} data-testid="today-quota-decided">
        <span>{t('مكالمات اتحسمت النهارده', 'Decided calls today')}</span><span>{quota.decided.done}</span>
      </div>
    </>
  );
};

const TodayQuotaWidget = () => {
  const { dir, t } = useOfficeLanguage();
  type Response = { report: MonthlyTarget | null; inventoryGap?: InventoryGap | null };
  const [response, setResponse] = useState<Response | undefined | 'failed'>(undefined);
  const report = response === 'failed' ? 'failed' : response?.report;

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    callRoute<Response>('/monthly-target', {})
      .then((answer) => { if (active) setResponse(answer); })
      .catch(() => {
        if (!active) return;
        setResponse('failed');
        enqueueSnackbar({ message: t('مقدرتش أحمل حصة النهارده', 'Could not load today’s quota'), variant: 'error' });
      });
    return () => { active = false; };
  }, [t, revision]);

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="today-quota">
      {report === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {report === null ? <span style={styles.muted}>{t('حصة النهارده مش متاحة ليك', 'You do not have access to today’s quota')}</span> : null}
      {report === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل حصة النهارده، جرب تعمل refresh', 'Could not load today’s quota. Refresh the page.')}</span> : null}
      {report && report !== 'failed' && report.uncertain && <strong role="alert" data-testid="today-receipt-warning">
        {t('في دفعات مش داخلة في التحصيل. راجعها في الفلوس.', 'Some receipts are excluded from collections. Review them in Money.')}
      </strong>}
      {response && response !== 'failed' && response.report && <Quota report={response.report} inventoryGap={response.inventoryGap} />}
      {report !== null && report !== undefined && (
        <button type="button" data-testid="today-quota-refresh" style={{ minHeight: 40 }} onClick={() => { setResponse(undefined); setRevision((value) => value + 1); }}>
          {t('تحديث حصة النهارده', 'Refresh today’s quota')}
        </button>
      )}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: TODAY_QUOTA_FRONT_COMPONENT,
  name: 'today-quota-front-component',
  description: 'حصة النهارده: the gap to this month\'s target, and today\'s share of the calls it takes, on اليوم',
  component: TodayQuotaWidget,
});
