import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type ReactNode, useEffect, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar } from 'twenty-sdk/front-component';

import { CollectionGap } from 'src/front-components/collection-gap';
import { InventoryPanel } from 'src/front-components/inventory-gap';
import { ReleasePlan } from 'src/front-components/release-plan';
import { type InventoryGap } from 'src/jobs/inventory-gap';
import { callRoute } from 'src/front-components/app-route';
import { MONTHLY_TARGET_FRONT_COMPONENT } from 'src/ids';
import { type Source, type Rate } from 'src/jobs/monthly-plan';
import { type ReleaseState } from 'src/jobs/accepted-release';
import { type CollectionReport } from 'src/jobs/collection-gap';
import { type MonthRow } from 'src/jobs/monthly-target';

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', boxSizing: 'border-box', width: '100%' },
  headline: { fontSize: 16, fontWeight: 600 },
  muted: { fontSize: 12, color: '#6b7280' },
  columns: { display: 'flex', gap: 24, flexWrap: 'wrap' },
  column: { display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 280px', minWidth: 0 },
  heading: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', gap: 12, justifyContent: 'space-between', fontSize: 13 },
  table: { borderCollapse: 'collapse', fontSize: 13, width: '100%' },
  cell: { padding: '4px', textAlign: 'start', borderBottom: '1px solid #e5e7eb' },
  headCell: { padding: '4px', textAlign: 'start', borderBottom: '1px solid #d1d5db', fontWeight: 600 },
} as const;

const format = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 6 });
const egp = (value: number, currency: string) => `${format(value)} ${currency}`;
const button = {
  display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, alignItems: 'center',
  font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid #94a3b888',
  borderRadius: 6, padding: '6px 10px', width: '100%', minHeight: 40, textAlign: 'start', cursor: 'pointer',
} as const;

const Step = ({ id, label, value, children }: { id: string; label: string; value: string; children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" style={button} aria-expanded={open} data-testid={`monthly-target-${id}`} onClick={() => setOpen(!open)}>
        <span>{open ? '−' : '+'} {label}</span>
        <bdi style={{ fontWeight: 600 }}>{value}</bdi>
      </button>
      {open && <div data-testid={`monthly-target-${id}-detail`} style={{ padding: 8, lineHeight: 1.6 }}>{children}</div>}
    </div>
  );
};

const Records = ({ rows, label }: { rows: Source[]; label: string }) => {
  const { t, locale } = useOfficeLanguage();
  const currency = t('ج', 'EGP');
  return (
    <div>
      <strong>{label} · {rows.length}</strong>
      {!rows.length && <div>{t('مفيش سجلات مؤرخة', 'No dated records')}</div>}
      {rows.map(({ entity, id, at, amount, dealId, buyerId }) => (
        <div key={`${entity}-${id}-${at}`} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minHeight: 40 }}>
          <a href={`/object/${entity}/${id}`} target="_blank" rel="noopener noreferrer">
            {label} · <bdi>{new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium' })}</bdi>
            {amount !== undefined && <> · <bdi>{egp(amount, currency)}</bdi></>}
          </a>
          {buyerId && entity !== 'person' && <a href={`/object/person/${buyerId}`} target="_blank" rel="noopener noreferrer">{t('المشتري', 'Buyer')}</a>}
          {dealId && <a href={`/object/deal/${dealId}`} target="_blank" rel="noopener noreferrer">{t('الصفقة', 'Deal')}</a>}
        </div>
      ))}
    </div>
  );
};

const Measurement = ({ rate }: { rate: Rate | null }) => {
  const { t } = useOfficeLanguage();
  return (
    <div>
      {rate ? <>
        {t('المقاس الشهر ده من المشترين اللي وصلوا للخطوة بالترتيب', 'Measured this month from distinct buyers progressing in order')}
        {' · '}<bdi dir="ltr">{rate.advanced} / {rate.reached} = {format(rate.advanced / rate.reached * 100)}%</bdi>
      </> : t('مفيش دليل كفاية لقياس النسبة', 'Insufficient evidence to measure this rate')}
    </div>
  );
};

const MonthByMonth = ({ months }: { months: MonthRow[] }) => {
  const { t } = useOfficeLanguage();
  const currency = t('ج', 'EGP');
  const peak = Math.max(...months.map((row) => row.collected));
  return (
    <div style={styles.column} data-testid="monthly-target-months">
      <span style={styles.heading}>{t('الفلوس اللي دخلت كل شهر', 'Monthly receipts')}</span>
      <table style={styles.table}>
        <thead>
          <tr>
            <th style={styles.headCell}>{t('الشهر', 'Month')}</th>
            <th style={styles.headCell}>{t('صفقات اتفقنا عليها', 'Deals agreed')}</th>
            <th style={styles.headCell}>{t('عمولتها المتوقعة', 'Expected commission')}</th>
            <th style={styles.headCell}>{t('اتحصّل في الشهر', 'Collected that month')}</th>
          </tr>
        </thead>
        <tbody>
          {months.map((row) => (
            <tr key={row.month} data-testid={`monthly-target-month-${row.month}`}>
              <td style={styles.cell}>
                <bdi>{row.month}</bdi>
              </td>
              <td style={styles.cell}>{row.deals}</td>
              <td style={styles.cell}>{egp(row.expected, currency)}</td>
              <td style={styles.cell}>
                {row.uncertain && !row.collected ? t('غير مؤكد', 'Unconfirmed')
                  : <>{row.uncertain && t('المؤكد بس · ', 'Confirmed only · ')}{egp(row.collected, currency)}</>}
                {peak > 0 && <div aria-hidden="true" style={{
                  height: 4, marginTop: 4, borderRadius: 2, background: '#126456', width: (100 * row.collected / peak) + '%',
                }} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <span style={styles.muted}>{t('ممكن التحصيل يكون من صفقات شهور فاتت.', 'Payments can come from deals agreed in earlier months.')}</span>
    </div>
  );
};

const Report = ({ report, inventoryGap, release, refresh }: {
  release: ReleaseState;
  report: CollectionReport;
  inventoryGap: InventoryGap | null;
  refresh: () => void;
}) => {
  const { t } = useOfficeLanguage();
  const currency = t('ج', 'EGP');
  const { worksheet: plan, target, quota } = report;
  const { assumptions, sources, raw, measured, historyAvailable } = plan;
  const cash = plan.mode === 'cash';
  const units = (value: number) => cash
    ? egp(value, currency)
    : t(
        value === 1 ? 'صفقة واحدة' : value === 2 ? 'صفقتين' : `${value} ${value % 100 >= 3 && value % 100 <= 10 ? 'صفقات' : 'صفقة'}`,
        value === 1 ? '1 deal' : `${value} deals`,
      );
  const confirmed = t('المؤكد بس', 'Confirmed only');
  const gross = report.uncertain && !report.collected ? t('غير مؤكد', 'Unconfirmed') : egp(report.collected, currency);
  const days = quota.daysLeft;
  const remaining = t(
    days === 1 ? 'النهارده آخر يوم' : days === 2 ? 'فاضل يومين بالنهارده' : `فاضل ${days} ${days <= 10 ? 'أيام' : 'يوم'} بالنهارده`,
    days === 1 ? '1 day left including today' : `${days} days left including today`,
  );
  const origin = plan.custom ? t('إدخال المكتب', 'Office entry') : t('افتراضي', 'Default');
  const agreed = t('صفقات اتفقنا عليها', 'Deals agreed');
  const receipts = t('دفعات العمولة', 'Commission receipts');
  const closed = t('صفقات خلصت', 'Closed deals');
  const held = t('معاينات بحضور المشتري', 'Attended viewings');
  const qualified = t('محادثات مؤهلة', 'Qualified conversations');
  const attempts = t('محاولات تواصل', 'Outreach attempts');
  const counts = (value: number | null) => value === null ? '—' : format(value);
  const history = historyAvailable
    ? <>{t('حجوزات', 'Bookings')} {sources.bookings.length} · {held} {sources.attendance.length}</>
    : t('سجل المشتري مش متاح', 'Buyer history unavailable');
  return (
    <>
      {report.uncertain && <strong role="alert" data-testid="monthly-receipt-warning">
        {t('في دفعات محتاجة مراجعة. التحصيل بيشمل المبالغ المؤكدة بس. افتح دفعات العمولة لمراجعتها.',
          'Some receipts need review. Collections include confirmed amounts only. Open gross commission collected to inspect them.')}
      </strong>}
      <div data-testid="monthly-target-headline">
        {target === null ? (
          <>
            <span style={styles.headline}>{t('اتحصّل الشهر ده', 'Collected this month')} {gross}</span>
            <div>{report.targetInvalid ? t('راجع صيغة الهدف والافتراضات', 'Check the target and assumption format') : t('مفيش هدف شهري', 'No monthly target')}</div>
          </>
        ) : (
          <>
            <span style={styles.headline}>
              {cash ? t('اتحصّل', 'Collected') : t('خلصنا', 'Closed')} {cash ? gross : units(plan.actual)} {t('من', 'of')} {units(target)} {!(cash && report.uncertain) && '(' + Math.round(plan.actual / target * 100) + '%)'}
            </span>
            {cash && report.pace !== null && <div>{t('المفروض نكون وصلنا', 'Expected by today')} {egp(report.pace, currency)}</div>}
            <div>{quota.gap === 0 ? t('وصلنا هدف الشهر', 'Monthly target reached') : remaining}</div>
          </>
        )}
      </div>
      <div>
        <a href="/settings/applications#installed" data-testid="monthly-target-settings" target="_blank" rel="noopener noreferrer">
          {t('عدّل الهدف والافتراضات', 'Edit target and assumptions')}
        </a>{' · '}{t('مثبت ← عقارات الأمين ← الإعدادات ←', 'Installed → Al-Amin Real Estate → Settings →')} <bdi>MONTHLY_TARGET</bdi>
        <div>{t('اكتب', 'Enter')} <bdi>60000</bdi> {t('للجنيه أو', 'for EGP or')} <bdi dir="ltr">deals:2</bdi> {t('لصفقتين. بعد الحفظ حدّث الهدف.', 'for two deals. Refresh the target after saving.')}</div>
        <div>{t('لتعديل الافتراضات ضيف في الآخر', 'To change assumptions append')} <bdi dir="ltr">;30000;10;30;20;20</bdi>
          {' · '}{t('عمولة الصفقة بالجنيه، نسبة الإغلاق، نسبة الحضور، نسبة التأهيل، هامش المحاولات (النسب بالمية).', 'EGP per deal, close %, attendance %, qualification %, extra attempts %.')}</div>
      </div>
      <div style={styles.columns}>
        <div style={styles.column}>
          <span style={styles.heading}>{t('الشهر ده بتوقيت القاهرة', 'This month in Cairo')} · <bdi>{report.month}</bdi></span>
          <div>{t('من نص الليل أول يوم لحد قبل بداية الشهر الجاي. بنحسب تاريخ الاتفاق للصفقات وتاريخ الدفع للتحصيل.', 'From midnight on the first up to the next month. Deals use the agreement date. Receipts use the payment date.')}</div>
          <div style={styles.row} data-testid="monthly-target-deals"><span>{agreed}</span><bdi>{report.deals}</bdi></div>
          <div style={styles.row} data-testid="monthly-target-booked"><span>{t('مكالمات اتحجز فيها معاد', 'Calls with a booking')}</span><bdi>{report.booked}</bdi></div>
          <div style={styles.row} data-testid="monthly-target-decided"><span>{t('مكالمات اتحسمت', 'Decided calls')}</span><bdi>{report.decided}</bdi></div>
          {report.collections && <Step id="collections" label={t('باقي العمولة على صفقات الشهر', 'Outstanding on this month’s deals')} value={report.collections[0].uncertain ? t('محتاج مراجعة', 'Needs review') : egp(report.collections[0].outstanding, currency)}>
            <CollectionGap periods={report.collections} refresh={refresh} />
          </Step>}
          <Step id="agreed" label={t('العمولة المتفق عليها', 'Agreed commission')} value={egp(report.agreedExpected, currency)}>
            {t('مجموع عمولة المشتري والبائع المتوقعة على الصفقات السارية.', 'Sum of expected buyer and seller commissions on active deals.')}
            <Records rows={sources.agreed} label={agreed} />
          </Step>
          <Step id="receipts" label={t('إجمالي عمولة المكتب المحصّلة', 'Gross commission collected')} value={report.uncertain && report.collected ? confirmed + ' · ' + gross : gross}>
            {t('بنجمع دفعات العمولة بس، قبل تقسيمها. العربون ورسوم المعاينة ومدفوعات الشركاء بره الحساب.', 'Sum of commission receipts before shares. Deposits, viewing fees and partner payouts are excluded.')}
            {report.disputedReceiptIds?.map((id, index) => (
              <div key={id} style={{ minHeight: 40 }}>
                <a href={'/object/dealPayment/' + id} target="_blank" rel="noopener noreferrer">
                  {t('راجع الدفعة المستبعدة', 'Review excluded receipt')} {index + 1} ↗
                </a>
              </div>
            ))}
            <Records rows={sources.receipts} label={receipts} />
          </Step>
          <Step id="closed" label={closed} value={format(sources.closed.length)}>
            <Records rows={sources.closed} label={closed} />
          </Step>
          <Step id="attendance" label={t('الحجز والحضور', 'Booking and attendance')} value={historyAvailable ? `${sources.bookings.length} / ${sources.attendance.length}` : '—'}>
            <div>{history}</div>
            {t('الحجز لوحده مش حضور. بنحسب المعاينة مرة واحدة لما يتسجل إن المشتري حضر.', 'A booking alone does not count. Each viewing counts once when attendance is recorded.')}
            {historyAvailable && <>
              <Records rows={sources.bookings} label={t('حجوزات', 'Bookings')} />
              <Records rows={sources.attendance} label={held} />
            </>}
          </Step>
        </div>
        {target !== null && quota.gap !== null && raw && <div style={styles.column}>
          <span style={styles.heading}>{t('المطلوب عشان نوصل للهدف', 'What it takes to close the gap')}</span>
          <div>{origin} · {t('بنكمل الحساب من غير تقريب وبنقرّب المطلوب لفوق في الآخر بس. النسب المقاسة للمقارنة.', 'We keep full precision and round each action up at the end. Measured rates are for comparison.')}</div>
          <Step id="gap" label={t('المتبقي', 'Gap')} value={units(quota.gap)}>
            <div>{t('الهدف ناقص الفعلي، وأقل قيمة صفر', 'Target minus actual, with a minimum of zero')}</div>
            <bdi dir="ltr">{units(target)} − {units(plan.actual)}</bdi>
            <Records rows={cash ? sources.receipts : sources.closed} label={cash ? receipts : closed} />
          </Step>
          <Step id="deals-needed" label={t('صفقات مطلوبة', 'Closed deals needed')} value={counts(plan.deals)}>
            <div>{cash ? t('المتبقي ÷ عمولة الصفقة', 'Gap ÷ commission per deal') : t('عدد الصفقات المتبقية', 'Remaining deal count')} · <bdi dir="ltr">{units(quota.gap)}{cash && ` ÷ ${egp(assumptions.commission, currency)}`} = {format(raw.deals)}</bdi></div>
            <Records rows={cash ? sources.receipts : sources.closed} label={cash ? receipts : closed} />
          </Step>
          <Step id="held" label={held} value={counts(plan.held)}>
            <div>{t('الصفقات ÷ نسبة الإغلاق من الحضور', 'Deals ÷ close rate after attendance')} · <bdi dir="ltr">{format(raw.deals)} ÷ {assumptions.close}% = {format(raw.held)}</bdi></div>
            {historyAvailable && <>
              <Measurement rate={measured.close} />
              <Records rows={sources.closed} label={closed} />
              <Records rows={sources.attendance} label={held} />
            </>}
            <div>{history}</div>
          </Step>
          <Step id="conversations" label={qualified} value={counts(plan.conversations)}>
            <div>{t('الحضور ÷ نسبة الحضور من المحادثات', 'Attendance ÷ attendance rate after conversation')} · <bdi dir="ltr">{format(raw.held)} ÷ {assumptions.held}% ≈ {format(raw.conversations)}</bdi></div>
            {historyAvailable ? <>
              <Measurement rate={measured.held} />
              <Records rows={sources.attendance} label={held} />
              <Records rows={sources.qualified} label={qualified} />
            </> : history}
          </Step>
          <Step id="attempts" label={attempts} value={counts(plan.attempts)}>
            <div>{t('المحادثات ÷ نسبة التأهيل مع هامش إضافي', 'Conversations ÷ qualification rate with extra attempts')} · <bdi dir="ltr">{format(raw.conversations)} ÷ {assumptions.qualified}% × (1 + {assumptions.buffer}%) ≈ {format(raw.attempts)}</bdi></div>
            {historyAvailable ? <>
              <div>{t('بنحسب محاولات الاتصال المؤرخة بالمشتري والتأهيل لما يتسجل انتقاله لمرحلة مؤهّل.', 'Attempts use dated buyer calls. Qualification uses dated moves to the qualified stage.')}</div>
              <Measurement rate={measured.qualified} />
              <Records rows={sources.qualified} label={qualified} />
              <Records rows={sources.attempts} label={attempts} />
            </> : history}
          </Step>
          <Step id="daily" label={t('محاولات النهارده', 'Attempts today')} value={counts(plan.daily)}>
            {t('المحاولات ÷ الأيام المتبقية بالنهارده', 'Attempts ÷ days left including today')} · <bdi dir="ltr">{format(raw.attempts)} ÷ {quota.daysLeft}</bdi>
            {historyAvailable && <Records rows={sources.attempts} label={attempts} />}
          </Step>
        </div>}
      </div>
      <ReleasePlan key={JSON.stringify([report.month, report.day, target, plan.gap, plan.mode, assumptions, release.revision, release.canAccept])}
        report={report} release={release} />
      {inventoryGap && <InventoryPanel gap={inventoryGap} held={plan.held} />}
      <MonthByMonth months={report.months} />
    </>
  );
};

const MonthlyTargetWidget = () => {
  const { dir, t } = useOfficeLanguage();
  type Response = { report: null } | { report: CollectionReport; inventoryGap: InventoryGap | null; release: ReleaseState };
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
        enqueueSnackbar({ message: t('مقدرتش أحمل الهدف الشهري', 'Could not load the monthly target'), variant: 'error' });
      });
    return () => { active = false; };
  }, [t, revision]);

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid="monthly-target">
      {report !== null && report !== undefined && (
        <button type="button" style={{ ...button, justifyContent: 'center' }} data-testid="monthly-target-refresh" onClick={() => { setResponse(undefined); setRevision((value) => value + 1); }}>
          {t('تحديث الهدف الشهري', 'Refresh monthly target')}
        </button>
      )}
      {report === undefined ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {report === null ? <span style={styles.muted}>{t('الهدف الشهري مش متاح ليك', 'You do not have access to the monthly target')}</span> : null}
      {report === 'failed' ? <span style={styles.muted}>{t('مقدرتش أحمل الهدف الشهري، جرب تعمل refresh', 'Could not load the monthly target. Refresh the page.')}</span> : null}
      {response && response !== 'failed' && response.report && (
        <Report report={response.report} inventoryGap={response.inventoryGap} release={response.release} refresh={() => setRevision((value) => value + 1)} />
      )}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: MONTHLY_TARGET_FRONT_COMPONENT,
  name: 'monthly-target-front-component',
  description: 'الهدف الشهري: this month against the commission target, and the deals and calls it takes, on الفلوس',
  component: MonthlyTargetWidget,
});
