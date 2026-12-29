import { type Ref } from 'react';

import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type AreaInput } from 'src/jobs/market';
import { unitLabel } from 'src/pricing/display';
import { difference, type SaleEvidence } from 'src/pricing/range';
import { type Reference } from 'src/pricing/reference';

const numbers = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const control = { cursor: 'pointer', padding: '6px 10px', borderRadius: 6, border: '1px solid #99c2bd', background: '#edf8f7', color: '#124942' };

const usePriceDisplay = () => {
  const { en, t, locale } = useOfficeLanguage();
  const number = (value: number | null) => value === null ? t('غير متاح', 'Unavailable') : numbers.format(value);
  const signed = (value: number) => <bdi dir="ltr">{value > 0 ? '+' : ''}{number(value)}</bdi>;
  const timestamp = (at: string) => new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo' });
  return { en, t, number, signed, timestamp };
};

export const OwnerAnswer = ({ evidence, ask, size, expanded }: {
  evidence: SaleEvidence; ask: number | null; size: number | null; expanded: boolean;
}) => {
  const { t, number, signed } = usePriceDisplay();
  const confidence = { insufficient: t('البيانات مش كفاية', 'Insufficient data'), low: t('الثقة قليلة', 'Low confidence'), medium: t('ثقة متوسطة', 'Moderate confidence'), high: t('ثقة عالية', 'High confidence') };
  const { range, points } = evidence;
  const gap = range && difference(ask, range.low, range.high);
  return <div data-testid="owner-answer">
    <div>{t('تقدير السوق ·', 'Market estimate ·')} {confidence[evidence.confidence]} {t('· بيع تمّ فعلًا في', '· Completed sales of')} {points.length} {t('عقار تاني', points.length === 1 ? 'other property' : 'other properties')}</div>
    {!range ? <strong>{t('مقدرش أحدد سعر عادل دلوقتي. محتاجين بيوع أكتر لعقارات شبه دي في نفس المنطقة، تكرار الإعلان مش كفاية.', 'There are too few completed sales of similar properties in this area to estimate a fair price. Repeat ads do not count.')}</strong> :
      <div>
        <strong>{t('اللي اتباع هنا بمواصفات قريبة كان في حدود', 'Comparable local sales suggest a range of')} {number(range.low)} {t('لـ', 'to')} {number(range.high)} {t('جنيه لمساحة زي دي.', 'EGP for this size.')}</strong>{' '}
        {gap === null ? t('محتاجين السعر المطلوب بالجنيه عشان نقارن.', 'Enter the asking price in EGP to compare.') : gap === 0 ? t('المطلوب جوّه النطاق.', 'The asking price is within range.') :
          <strong style={{ color: gap > 0 ? '#8a350a' : '#07564a', background: gap > 0 ? '#fff4df' : '#e5faf4' }}>
            {t('المطلوب', 'Asking price')} {number(ask)} {t('جنيه', 'EGP')} {gap > 0 ? t('أعلى من الحد الأعلى', 'above the upper limit') : t('أقل من الحد الأدنى', 'below the lower limit')} {number(gap > 0 ? range.high : range.low)} {t('جنيه بـ', 'EGP by')} {number(Math.abs(gap))} {t('جنيه (', 'EGP (')}{signed(gap)}).
          </strong>}
      </div>}
    {expanded && <>
      <div>{t('بنستخدم آخر صفقة خلصت لكل عقار حسب تاريخ الاتفاق في آخر ١٨٠ يوم. مخرجناش برّه المنطقة. الإعلان والعقد اللي لسه مخلصش مش محسوبين.', 'We use the latest completed sale for each property in this area by agreement date within the past 180 days. We exclude ads and unfinished sales.')}</div>
      <div>{t('الوزن بينزل للنص كل ٩٠ يوم. العدد الفعّال = مجموع الأوزان تربيع ÷ مجموع مربعاتها ≈', 'Weight halves every 90 days. Effective count = squared sum of weights ÷ sum of squared weights ≈')} {number(evidence.effective)}{t('. أقل من ٣ مش كفاية، ومن ٣ لأقل من ٥ الثقة قليلة، ومن ١٥ عالية.', '. Below 3 is insufficient. Confidence is low from 3 to under 5 and high from 15 onward.')}</div>
      {range && <div>{t('بنرتّب سعر المتر ونجمّع الأوزان. عند ٢٥٪ و٥٠٪ و٧٥٪ بنضرب في المساحة ونقرّب لأقرب جنيه.', 'We sort prices per m² and add their weights. At 25%, 50% and 75% we multiply by the size and round to the nearest pound.')}
        {range.rates.map((rate, i) => <div key={i}>{[t('الحد الأدنى', 'Lower limit'), t('الوسيط', 'Median'), t('الحد الأعلى', 'Upper limit')][i]} · <bdi dir="ltr">{number(rate)} × {number(size)} ≈ {number([range.low, range.middle, range.high][i])}</bdi> {t('جنيه', 'EGP')}</div>)}
      </div>}
    </>}
  </div>;
};

const Inputs = ({ rows }: { rows: (AreaInput & { change?: string | null })[] }) => {
  const { en, t, number, timestamp } = usePriceDisplay();
  const changes: Record<string, string> = { entered: t('دخل الحساب', 'Added'), changed: t('اتغيّر', 'Changed'), expired: t('عدّى ١٨٠ يوم', 'Over 180 days old'), removed: t('خرج من الحساب، السبب مش مسجّل', 'Removed, reason unknown') };
  const reasons = { duplicate: t('متكرر مع صفقة', 'Duplicates a deal'), cancelled: t('الصفقة اتفركشت', 'Deal fell through'), invalid: t('السعر أو المساحة مش صالحين للحساب', 'Invalid price or size') };
  return <>
    {rows.map((input) => <div key={input.kind + input.id} style={{ paddingBlock: 4 }}>
      <a href={`/object/${input.kind}/${input.id}`} target="_blank" rel="noopener noreferrer">{input.kind === 'deal' ? t('الصفقة', 'Deal') : t('الإعلان', 'Ad')} ↗</a>
      {' · '}{timestamp(input.date)} · {number(input.price)} {t('جنيه', 'EGP')} {widgetLabel(unitLabel(input.unit), en)}
      {input.sizeM2 && input.sizeM2 > 0 ? t(` · ${number(input.sizeM2)} م²`, ` · ${number(input.sizeM2)} m²`) : ''}
      {input.excluded ? t(` · مستبعد: ${reasons[input.excluded]}`, ` · Excluded · ${reasons[input.excluded]}`) : t(` · ≈ ${number(input.rate)} جنيه للمتر`, ` · ≈ ${number(input.rate)} EGP/m²`)}
      {input.change && <strong> · {changes[input.change]}</strong>}
    </div>)}
  </>;
};

export const AreaReference = ({ reference, size, open, onToggle, toggle }: {
  reference: Reference; size: number | null; open: boolean; onToggle: () => void; toggle: Ref<HTMLButtonElement>;
}) => {
  const { t, number, signed, timestamp } = usePriceDisplay();
  const { value, audit, total, gap, storedGap, queued, edit } = reference;
  return <div data-testid="area-reference">
    <button type="button" ref={toggle} data-testid="area-toggle" style={control} aria-expanded={open} onClick={onToggle}>
      {t('مرجع المنطقة ·', 'Area reference ·')} {number(value)} {t('جنيه للمتر ·', 'EGP/m² ·')} {open ? t('رجوع للعرض', 'Back to listing') : t('اتحسب إزاي؟', 'How was this calculated?')}
    </button>
    <div>{t('للمراجعة بس · ممكن يجمع إعلانات وصفقات وممكن يشمل نفس العقار. مش احتمال البيع.', 'For review only. The reference can include ads, deals and this property. It does not predict a sale.')}</div>
    {total !== null && <div>{t('مرجع المساحة ·', 'Reference for this size ·')} <bdi dir="ltr">{number(value)} {t('جنيه للمتر', 'EGP/m²')} × {number(size)} {t('م²', 'm²')} = {number(total)}</bdi> {t('جنيه', 'EGP')}</div>}
    {open && <div data-testid="area-audit" style={{ maxHeight: '36vh', overflowY: 'auto' }} tabIndex={0}>
      <div>{t('فرق المطلوب الحالي عن المرجع ·', 'Current asking price vs. reference ·')} {gap === null ? t('مش متاح', 'Unavailable') : <strong style={{ background: '#edf8f7', color: '#124942' }}>{signed(gap)}{t('٪', '%')} {gap > 0 ? t('أعلى', 'higher') : gap < 0 ? t('أقل', 'lower') : t('مساوي', 'equal')}</strong>}</div>
      {storedGap !== gap && <div>{t('القائمة مستنية إعادة الحساب · الفرق المحفوظ', 'Pending recalculation · Saved difference')} {storedGap === null ? t('مش متاح', 'Unavailable') : <>{signed(storedGap)}{t('٪', '%')}</>}</div>}
      <div>{queued ? t('في', 'In') : t('مش في', 'Outside')} {t('«أعلى من السوق» · لازم الفرق بعد التقريب يبقى ٢٠٫١٪ أو أكتر والعرض لسه ما اتباعش ولا اتسحب.', '“Above market” · The rounded difference must be at least 20.1% and the listing must be neither sold nor withdrawn.')}</div>
      <div>{t('بناخد سعر المتر لكل سجل بيع مربوط بعقار خلال ١٨٠ يوم. الإجمالي بنقسمه على المساحة، والقيراط على ١٧٥. بنرتّب ونختار القيمة اللي في النص أو متوسط الاتنين اللي في النص.', 'We use the price per m² of each sale record linked to a property within 180 days. We divide totals by size and qirat prices by 175. We take the middle value or average the two middle values.')}</div>
      {edit && <div>
        {edit.writer ? <>{t('تعديل يدوي باسم', 'Manual edit by')} <bdi>{edit.writer}</bdi></> : t('الكاتب مش محدد', 'Unknown editor')} {t('· وقت بداية السجل المجمّع', '· Combined record started')} {timestamp(edit.at)} {t('بتوقيت القاهرة', 'Cairo time')}
        <div>{t('السجل ممكن يجمع تعديلات خلال ١٠ دقايق. وقت كل تعديل والقيم اللي في النص مش محفوظين هنا.', 'The record can combine edits over 10 minutes. Individual edit times and intermediate values are unavailable.')}</div>
        {edit.before === null ? t('قيمة البداية مش متاحة', 'Starting value unavailable') : edit.before === value
          ? t(`السعر في أول السجل وآخره واحد: ${number(value)} جنيه للمتر.`, `The price started and ended at ${number(value)} EGP/m².`)
          : t(`أول السجل: ${number(edit.before)} · آخره: ${number(value)} جنيه للمتر`, `Start ${number(edit.before)} · End ${number(value)} EGP/m²`)}
      </div>}
      {!reference.auditAllowed ? <div>{t('تفاصيل الحساب مش متاحة بصلاحياتك.', 'You do not have access to the calculation details.')}</div> : !audit ?
        <div>{t('سجل الحساب ناقص. اسم التطبيق لوحده مش بيحدد تشغيل بعينه ولا سبب التغيير.', 'Incomplete calculation history. The app name alone cannot identify the run or explain the change.')}</div> : <>
          <div>{t('من', 'From')} {number(audit.priorValue)} {t('لـ', 'to')} {number(value)} {t('جنيه للمتر ·', 'EGP/m² ·')} {timestamp(audit.at)} {t('بتوقيت القاهرة', 'Cairo time')}</div>
          <div>{t('آخر حساب تلقائي محفوظ ·', 'Latest saved automatic calculation ·')} <bdi dir="ltr">{audit.version}</bdi> {t('· رقم التشغيل', '· Run ID')} <bdi dir="ltr">{audit.runId}</bdi></div>
          {audit.raw !== null && <div>{t('الوسيط ≈', 'Median ≈')} {number(audit.raw)}{t('، لأقرب جنيه', ', rounded to the nearest pound')} {number(value)}{t('، وبالآلاف', ', in thousands')} <bdi dir="ltr">{((value ?? 0) / 1000).toFixed(1)}k</bdi>.</div>}
          <Inputs rows={audit.inputs} />
          <Inputs rows={audit.departed} />
          {audit.previous ? <>
            <strong>{t('الحساب السابق ·', 'Previous calculation ·')} {timestamp(audit.previous.at)} · {number(audit.previous.value)} {t('جنيه للمتر', 'EGP/m²')}</strong>
            <div><bdi>{audit.previous.version} · {audit.previous.runId}</bdi></div>
            <Inputs rows={audit.previous.inputs} />
          </> : <div>{t('مدخلات الحساب السابق مش محفوظة، منقدرش نحدد السبب.', 'Previous inputs were not saved, so the reason is unknown.')}</div>}
        </>}
    </div>}
  </div>;
};
