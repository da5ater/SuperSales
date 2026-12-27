import { useState } from 'react';

import { BUYER_STAGES } from 'src/fields/person-stages';
import { reportText } from 'src/front-components/report-language';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type BuyerHistory, type BuyerObservation } from 'src/jobs/buyer-history';

const date = (value: string, locale: string) => new Date(value).toLocaleString(locale, {
  timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium',
});

export const BuyerCoverage = ({ coverage }: { coverage: BuyerHistory['coverage'] }) => {
  const { t, locale } = useOfficeLanguage();
  return (
    <div data-testid="buyer-history-coverage">
      <h2 style={{ margin: 0, fontSize: 16 }}>{t('تغطية المشترين · السجلات المتاحة ليك بس', 'Buyer coverage · Visible records only')}</h2>
      <div>
        {coverage.start ? <bdi>{date(coverage.start, locale)}</bdi> : t('مفيش أدلة مؤرخة', 'No dated evidence')}
        {' '}{t('لحد', 'through')} <bdi>{date(coverage.end, locale)}</bdi> · {t('بتوقيت القاهرة', 'Cairo time')}
      </div>
      <div>
        {t('مشترين من غير تكرار', 'Unique buyers')} {coverage.buyers} · {t('من غير دليل مؤرخ', 'Without dated evidence')} {coverage.undatedBuyers}
      </div>
      <div>
        {t('تغييرات المرحلة بالتكرار', 'Stage changes including repeats')} {coverage.transitions} · {t('أدلة مجهولة', 'Unknown observations')} {coverage.unknown} · {t('مستبعدة', 'Excluded')} {coverage.excluded}
      </div>
      {(coverage.unknown > 0 || coverage.undatedBuyers > 0) && (
        <strong>{t('السجل ناقص. النسب مبنية على الأدلة المؤرخة بس.', 'Incomplete history. Rates use dated evidence only.')}</strong>
      )}
    </div>
  );
};

const link = { display: 'inline-flex', alignItems: 'center', minHeight: 40, maxWidth: '100%' } as const;
const stages = new Map<string, string>(BUYER_STAGES.map(([code, label]) => [code, label]));

export const BuyerTimeline = ({ buyers }: { buyers: BuyerHistory['buyers'] }) => {
  const { t, en, locale } = useOfficeLanguage();
  const [selected, setSelected] = useState('');
  const buyer = buyers.find(({ id }) => id === selected);
  const kinds = {
    stage: t('مرحلة', 'Stage'), call: t('مكالمة', 'Call'), booking: t('حجز معاينة', 'Viewing booking'),
    attendance: t('حضور معاينة', 'Viewing attendance'), viewing: t('حالة المعاينة', 'Viewing status'),
    deal: t('صفقة', 'Deal'), close: t('إتمام الصفقة', 'Deal close'), obligation: t('التزام مالي', 'Obligation'),
    due: t('ميعاد الاستحقاق', 'Due date'), receipt: t('تحصيل', 'Receipt'), deposit: t('عربون', 'Deposit'),
    payment: t('دفعة', 'Payment'), correction: t('تصحيح', 'Correction'),
    assignment: t('توزيع في تجربة', 'Experiment assignment'), exposure: t('تعرّض فعلي للتجربة', 'Actual exposure'),
  } satisfies Record<BuyerObservation['kind'], string>;
  const provenance = {
    recorded: t('مسجّل', 'Recorded'), derived: t('مستنتج', 'Derived'), unknown: t('غير معروف', 'Unknown'),
  };
  const statuses: Record<string, string> = {
    DISPUTED: t('المبلغ محتاج مراجعة ومش داخل في التحصيل', 'Amount needs review and is excluded from collections'),
    COLLECTION_DUE: t('تحصيل العمولة', 'Commission collection'),
    ASSIGNED: t('نسخة معتمدة', 'Approved version'), PHONE: t('مكالمة', 'Phone'),
    SIMULATED_WHATSAPP: t('محاكاة واتساب', 'Simulated WhatsApp'),
    CLEARED: t('اتشالت المرحلة', 'Stage cleared'), BOOKED: t('محجوز', 'Booked'), CONFIRMED: t('متأكدة', 'Confirmed'), DONE: t('اتعملت', 'Completed'),
    CANCELLED: t('اتلغت', 'Cancelled'), NO_SHOW: t('ماجاش', 'No-show'), NO_ANSWER: t('مردش', 'No answer'),
    CALL_BACK: t('نكلمه تاني', 'Call back'), INTERESTED: t('مهتم', 'Interested'),
    NOT_INTERESTED: t('مش مهتم', 'Not interested'), WRONG_NUMBER: t('رقم غلط', 'Wrong number'),
    SPOKE: t('اتكلمنا', 'Spoke'), AGREED: t('اتفقنا', 'Agreed'), CONTRACT_SIGNED: t('اتكتب العقد', 'Contract signed'),
    CLOSED: t('خلصت', 'Closed'), FELL_THROUGH: t('اتفركشت', 'Fell through'),
    BUYER_COMMISSION: t('عمولة المكتب من المشتري', 'Office commission from buyer'),
    SELLER_COMMISSION: t('عمولة المكتب من البايع', 'Office commission from seller'),
    PARTNER_PAYOUT: t('دفعة للشريك', 'Partner payout'), DEPOSIT: kinds.deposit, UNKNOWN: provenance.unknown,
  };
  const label = (code: string) => reportText(stages.get(code) ?? statuses[code] ?? code, en);
  const timestamp = (row: BuyerObservation) => {
    if (!row.occurredAt) return t('التاريخ مش معروف', 'Date unknown');
    return row.kind === 'due' ? row.occurredAt.slice(0, 10) : date(row.occurredAt, locale);
  };
  const title = (row: BuyerObservation) => {
    if (row.simulated) return t('محاكاة واتساب · مفيش رسالة اتبعتت', 'Simulated WhatsApp · Nothing sent');
    const kind = row.kind === 'stage' && row.evidenceId.startsWith('snapshot:')
      ? t('المرحلة الحالية بس', 'Current stage only') : kinds[row.kind];
    const status = label(row.status);
    if (row.from) return `${kind} · ${label(row.from)} ${t('←', '→')} ${status}`;
    return status && kind !== status ? `${kind} · ${status}` : kind;
  };
  const unnamed = t('مشتري من غير اسم', 'Unnamed buyer');
  return (
    <div>
      <label style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <strong>{t('سجل المشتري', 'Buyer history')}</strong>
        <select data-testid="buyer-history-select" value={selected} disabled={!buyers.length}
          style={{ font: 'inherit', minHeight: 40, minWidth: 0, maxWidth: '100%', flex: '1 1 160px', borderRadius: 4 }}
          onChange={(event) => setSelected(readSerializedValue(event) ?? '')}>
          <option value="">{buyers.length ? t('اختار مشتري', 'Select a buyer') : t('مفيش مشترين', 'No buyers')}</option>
          {buyers.map(({ id, name, observations }) => (
            <option dir="auto" key={id} value={id}>{name || unnamed} · {t('أدلة', 'Records')} {observations.length}</option>
          ))}
        </select>
      </label>
      {buyer && <div data-testid={'buyer-history-' + buyer.id}>
        <a style={link} href={'/object/person/' + buyer.id} target="_blank" rel="noopener noreferrer">{t('افتح ملف المشتري', 'Open buyer record')} ↗</a>
        {!buyer.observations.length && <div>{t('مفيش أدلة على مسار المشتري.', 'No buyer history recorded.')}</div>}
        <ol style={{ margin: 0, paddingInlineStart: 24 }}>
          {buyer.observations.map((row) => (
            <li key={`${row.kind}:${row.entity}:${row.evidenceId}`} style={{ borderTop: '1px solid #94a3b866', paddingBlock: 4 }}>
              <div>
                <bdi>{timestamp(row)}</bdi>
                {' · '}{provenance[row.provenance]}
              </div>
              <a style={link} data-testid={`buyer-history-${row.kind}-${row.evidenceId}`}
                href={`/object/${row.entity}/${row.entityId}`} target="_blank" rel="noopener noreferrer">
                <span>{title(row)} ↗</span>
              </a>
              {row.evidence && <div data-testid={'script-history-' + row.entityId} style={{ overflowWrap: 'anywhere' }}>
                <div>{t('النسخة المعتمدة', 'Approved version')} · <bdi>{row.evidence.versionId}</bdi> · <bdi>{row.evidence.script}</bdi></div>
                <div>{t('اللي قلته', 'What you said')} · <bdi>{row.evidence.words || t('مفيش كلام مسجّل', 'No words recorded')}</bdi></div>
                <div>{t('محاكاة واتساب', 'Simulated WhatsApp')} · <bdi>{row.evidence.whatsapp || t('مفيش محاكاة', 'No simulation')}</bdi></div>
                <div data-testid="script-limits">{t('مكالمة واحدة مش كفاية للحكم. المحاكاة مش رسالة اتبعتت.', 'One call is not enough to decide. A simulation does not count as a sent message.')}</div>
                {row.evidence.dealId && <a style={link} href={'/object/deal/' + row.evidence.dealId} target="_blank" rel="noopener noreferrer">
                  {t('افتح الصفقة المرتبطة', 'Open linked deal')} ↗
                </a>}
              </div>}
              {row.amountMicros != null && <> · <bdi dir="ltr">{row.currency ?? t('عملة غير معروفة', 'Currency unknown')} {(row.amountMicros / 1_000_000).toLocaleString(locale, { maximumFractionDigits: 6 })}</bdi></>}
              {row.scheduledAt && <div>{t('ميعاد المعاينة', 'Scheduled for')} · <bdi>{date(row.scheduledAt, locale)}</bdi></div>}
              {row.correctionOf && <div>{t('تصحيح للسجل', 'Corrects record')} · <bdi>{row.correctionOf}</bdi></div>}
            </li>
          ))}
        </ol>
      </div>}
    </div>
  );
};
