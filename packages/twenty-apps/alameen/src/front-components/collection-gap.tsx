import { useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type CollectionPeriod, type CollectionRow } from 'src/jobs/collection-gap';

const line = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const control = {
  color: 'inherit', background: 'transparent', font: 'inherit', minHeight: 40, maxWidth: '100%',
  border: '1px solid #94a3b888', borderRadius: 6, padding: '4px 8px', boxSizing: 'border-box',
} as const;
const button = { ...control, cursor: 'pointer' };
type Refresh = { refresh: () => void };

const DateEditor = ({ row, field, refresh }: Refresh & { row: CollectionRow; field: 'due' | 'followUp' }) => {
  const { t } = useOfficeLanguage();
  const due = field === 'due';
  const removeOnly = !due && row.status !== 'overdue';
  const current = due ? row.dueDate : row.followUpDate;
  const [value, setValue] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const busy = state === 'saving';
  const label = due ? t('ميعاد تحصيل العمولة', 'Commission due date') : t('مسودة متابعة التحصيل', 'Collection follow-up draft');
  const test = 'collection-' + field + '-' + row.id;
  const cancel = () => {
    setValue(null);
    setState('idle');
  };
  const save = async () => {
    setState('saving');
    const change = { id: row.id, updatedAt: row.updatedAt, field, date: value || null };
    const answer = await callRoute<{ saved: boolean }>('/monthly-target', { change }).catch(() => null);
    if (!answer?.saved) {
      setState('failed');
      return;
    }
    cancel();
    refresh();
  };
  return (
    <div style={line} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) cancel(); }}>
      {value === null ? <>
        <span>{label} · <bdi>{current ?? t('مش معروف', 'Unknown')}</bdi></span>
        {(due ? row.canEditDue : row.canEditFollowUp) && (
          <button type="button" style={button} data-testid={test} onClick={() => setValue(removeOnly ? '' : current ?? '')}>
            {due ? t('عدّل ميعاد التحصيل', 'Edit due date') : removeOnly ? t('امسح المسودة', 'Remove draft') : t('اقترح متابعة', 'Propose follow-up')}
          </button>
        )}
      </> : <>
        {!removeOnly && <><label>{label}{' '}
          <input type="date" dir="ltr" style={control} disabled={busy} data-testid={test + '-input'} value={value}
            onInput={(event) => setValue(readSerializedValue(event) ?? value)}
            onChange={(event) => setValue(readSerializedValue(event) ?? value)} />
        </label>
        {!due && <span>{t('من النهارده، للمكتب بس. مش هنبعت حاجة.', 'Today or later. Internal draft only. Nothing will be sent.')}</span>}
        <button type="button" style={button} data-testid={test + '-save'} disabled={busy || !value || value === current} onClick={() => void save()}>
          {due ? t('احفظ الميعاد', 'Save due date') : t('احفظ المسودة', 'Save draft')}
        </button>
        {current && <button type="button" style={button} disabled={busy} onClick={() => setValue('')}>{t('امسح التاريخ', 'Clear date')}</button>}
        </>}
        {current && !value && <button type="button" style={button} disabled={busy} onClick={() => void save()}>{t('أكّد المسح', 'Confirm removal')}</button>}
        <button type="button" style={button} disabled={busy} onClick={cancel}>{t('إلغاء', 'Cancel')}</button>
        {state === 'failed' && <span role="alert">{t('اتأكد من التاريخ وحدّث الهدف قبل ما تجرب تاني.', 'Check the date and refresh the target before retrying.')}</span>}
      </>}
    </div>
  );
};

export const CollectionGap = ({ periods, refresh }: Refresh & { periods: CollectionPeriod[] }) => {
  const { t, locale } = useOfficeLanguage();
  const [monthKey, setMonthKey] = useState('');
  const [filter, setFilter] = useState<'all' | 'paidLate' | CollectionRow['status']>('all');
  const period = periods.find((item) => item.month === monthKey) ?? periods[0];
  const money = (amount: number) => amount.toLocaleString('en-US', { maximumFractionDigits: 6 }) + t(' ج', ' EGP');
  const stamp = (at: string) => new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
  const labels = {
    unknown: t('من غير ميعاد', 'Due date unknown'), upcoming: t('لسه ميعادها مجاش', 'Upcoming'),
    dueToday: t('مستحقة النهارده', 'Due today'), overdue: t('فات ميعادها', 'Overdue'),
    settled: t('مفيش رصيد معروف', 'No known balance'), paidLate: t('اتحصّلت متأخر', 'Paid late'),
  };
  const rows = period.rows.filter((row) => filter === 'all' || (filter === 'paidLate' ? row.paidLate > 0 : row.status === filter));
  const reload = () => { setFilter('all'); refresh(); };
  return (
    <div data-testid="collection-gap">
      <div style={line}>
        {periods.map(({ month }) => (
          <button type="button" key={month} style={button} aria-pressed={period.month === month} data-testid={'collection-month-' + month}
            onClick={() => { setMonthKey(month); setFilter('all'); }}>{period.month === month && '✓ '}<bdi>{month}</bdi></button>
        ))}
      </div>
      <div>{t('بنقارن صفقات كل شهر حسب تاريخ الاتفاق بتوقيت القاهرة، بكل تحصيلاتها لحد دلوقتي.', 'Compare deals by agreement month in Cairo, including all their receipts to date.')}</div>
      {period.uncertain && <strong role="alert">
        {t('الأرقام المؤكدة بس. راجع الاتفاقات والدفعات قبل المتابعة.', 'Confirmed amounts only. Check terms and receipts before following up.')}
      </strong>}
      <div>{t('العمولة المتفق عليها', 'Agreed commission')} <bdi>{money(period.expected)}</bdi> · {t('إجمالي التحصيل قبل المصاريف', 'Gross receipts before outflows')} <bdi>{money(period.collected)}</bdi></div>
      <div>{t('بنحسب الباقي لكل طرف لوحده. التحصيل المتأخر جزء من المقبوض. التواريخ لوحدها متثبتش سبب التأخير.', 'Each side owes its own balance. Late receipts count as cash. Dates alone cannot prove why a payment was late.')}</div>
      <div style={line}>
        <button type="button" style={button} data-testid="collection-all" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          {t('كل الصفقات', 'All deals')} ({period.rows.length}) · {t('الباقي', 'Outstanding')} <bdi>{period.uncertain ? t('غير مؤكد', 'Unconfirmed') : money(period.outstanding)}</bdi>
        </button>
        {(['unknown', 'upcoming', 'dueToday', 'overdue', 'paidLate'] as const).map((key) => (
          <button type="button" key={key} style={button} data-testid={'collection-' + key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {filter === key && '✓ '}{labels[key]} · <bdi>{money(period[key])}</bdi>
          </button>
        ))}
      </div>
      {!rows.length && <div>{t('مفيش صفقات هنا', 'No matching deals')}</div>}
      {rows.map((row) => (
        <div key={row.id + row.updatedAt} style={{ borderTop: '1px solid #94a3b866', marginTop: 8, paddingTop: 8 }} data-testid={'collection-deal-' + row.id}>
          <div style={line}>
            <a href={'/object/deal/' + row.id} target="_blank" rel="noopener noreferrer"><bdi>{row.name || row.id}</bdi> ↗</a>
            {t('تاريخ الاتفاق', 'Agreed')} <bdi>{stamp(row.agreedAt)}</bdi>
          </div>
          <div>{t('المتفق عليه', 'Expected')} <bdi>{row.uncertain && !row.expected ? t('غير مؤكد', 'Unconfirmed') : money(row.expected)}</bdi> · {t('المقبوض', 'Received')} <bdi>{row.disputedReceiptIds?.length && !row.collected ? t('غير مؤكد', 'Unconfirmed') : money(row.collected)}</bdi> · <strong>{row.uncertain && t('الباقي غير مؤكد', 'Balance unconfirmed')}
            {(!row.uncertain || row.outstanding > 0) && <> {labels[row.status]} <bdi>{money(row.outstanding)}</bdi></>}</strong></div>
          {row.disputedReceiptIds?.map((id, index) => (
            <div key={id} style={line}>
              <a href={'/object/dealPayment/' + id} target="_blank" rel="noopener noreferrer">
                {t('راجع الدفعة المستبعدة', 'Review excluded receipt')} {index + 1} ↗
              </a>
            </div>
          ))}
          {!row.uncertain && !row.receipts.length && <div>{t('مفيش دفعات عمولة مسجلة', 'No recorded commission receipts')}</div>}
          {row.receipts.map((receipt) => (
            <div key={receipt.id} style={line}>
              <a href={'/object/dealPayment/' + receipt.id} target="_blank" rel="noopener noreferrer">
                {t('دفعة', 'Receipt')} · <bdi>{money(receipt.amount)}</bdi> · <bdi>{receipt.paidAt ? stamp(receipt.paidAt) : t('التاريخ مش معروف', 'Date unknown')}</bdi> ↗
              </a>
              {receipt.late && labels.paidLate}
            </div>
          ))}
          <DateEditor row={row} field="due" refresh={reload} />
          {(row.status === 'overdue' || row.followUpDate) && <DateEditor row={row} field="followUp" refresh={reload} />}
        </div>
      ))}
    </div>
  );
};
