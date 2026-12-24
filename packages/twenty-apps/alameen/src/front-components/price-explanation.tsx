import { type Ref } from 'react';

import { type AreaInput } from 'src/jobs/market';
import { unitLabel } from 'src/pricing/display';
import { difference, type SaleEvidence } from 'src/pricing/range';
import { type Reference } from 'src/pricing/reference';

const numbers = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const number = (value: number | null) => value === null ? 'غير متاح' : numbers.format(value);
const timestamp = (at: string) => new Date(at).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
const signed = (value: number) => <bdi dir="ltr">{value > 0 ? '+' : ''}{number(value)}</bdi>;
const control = { cursor: 'pointer', padding: '6px 10px', borderRadius: 6, border: '1px solid #99c2bd', background: '#edf8f7', color: '#124942' };
const confidence = { insufficient: 'البيانات مش كفاية', low: 'الثقة قليلة', medium: 'ثقة متوسطة', high: 'ثقة عالية' };

export const OwnerAnswer = ({ evidence, ask, size, expanded }: {
  evidence: SaleEvidence; ask: number | null; size: number | null; expanded: boolean;
}) => {
  const { range, points } = evidence;
  const gap = range && difference(ask, range.low, range.high);
  return <div data-testid="owner-answer">
    <div>تقدير السوق · {confidence[evidence.confidence]} · بيع تمّ فعلًا في {points.length} عقار تاني</div>
    {!range ? <strong>مقدرش أحدد سعر عادل دلوقتي. محتاجين بيوع أكتر لعقارات شبه دي في نفس المنطقة، تكرار الإعلان مش كفاية.</strong> :
      <div>
        <strong>اللي اتباع هنا بمواصفات قريبة كان في حدود {number(range.low)} لـ {number(range.high)} جنيه لمساحة زي دي.</strong>{' '}
        {gap === null ? 'محتاجين السعر المطلوب بالجنيه عشان نقارن.' : gap === 0 ? 'المطلوب جوّه النطاق.' :
          <strong style={{ color: gap > 0 ? '#8a350a' : '#07564a', background: gap > 0 ? '#fff4df' : '#e5faf4' }}>
            المطلوب {gap > 0 ? 'أعلى من الحد الأعلى' : 'أقل من الحد الأدنى'} بـ {number(Math.abs(gap))} جنيه ({signed(gap)}).
          </strong>}
      </div>}
    {expanded && <>
      <div>بنستخدم آخر صفقة خلصت لكل عقار حسب تاريخ الاتفاق في آخر ١٨٠ يوم. مخرجناش برّه المنطقة. الإعلان والعقد اللي لسه مخلصش مش محسوبين.</div>
      <div>الوزن بينزل للنص كل ٩٠ يوم. العدد الفعّال = مجموع الأوزان تربيع ÷ مجموع مربعاتها ≈ {number(evidence.effective)}. أقل من ٣ مش كفاية، ومن ٣ لأقل من ٥ الثقة قليلة، ومن ١٥ عالية.</div>
      {range && <div>بنرتّب سعر المتر ونجمّع الأوزان. عند ٢٥٪ و٥٠٪ و٧٥٪ بنضرب في المساحة ونقرّب لأقرب جنيه.
        {range.rates.map((rate, i) => <div key={i}>{['الحد الأدنى', 'الوسيط', 'الحد الأعلى'][i]} · <bdi dir="ltr">{number(rate)} × {number(size)} ≈ {number([range.low, range.middle, range.high][i])}</bdi> جنيه</div>)}
      </div>}
    </>}
  </div>;
};

const changes: Record<string, string> = { entered: 'دخل الحساب', changed: 'اتغيّر', expired: 'عدّى ١٨٠ يوم', removed: 'خرج من الحساب، السبب مش مسجّل' };
const reasons = { duplicate: 'متكرر مع صفقة', cancelled: 'الصفقة اتفركشت', invalid: 'السعر أو المساحة مش صالحين للحساب' };
const Inputs = ({ rows }: { rows: (AreaInput & { change?: string | null })[] }) => <>
  {rows.map((input) => <div key={input.kind + input.id} style={{ paddingBlock: 4 }}>
    <a href={`/object/${input.kind}/${input.id}`} target="_blank" rel="noopener noreferrer">{input.kind === 'deal' ? 'الصفقة' : 'الإعلان'} ↗</a>
    {' · '}{timestamp(input.date)} · {number(input.price)} جنيه {unitLabel(input.unit)}
    {input.sizeM2 && input.sizeM2 > 0 ? ` · ${number(input.sizeM2)} م²` : ''}
    {input.excluded ? ` · مستبعد: ${reasons[input.excluded]}` : ` · ≈ ${number(input.rate)} جنيه للمتر`}
    {input.change && <strong> · {changes[input.change]}</strong>}
  </div>)}
</>;

export const AreaReference = ({ reference, size, open, onToggle, toggle }: {
  reference: Reference; size: number | null; open: boolean; onToggle: () => void; toggle: Ref<HTMLButtonElement>;
}) => {
  const { value, audit, total, gap, storedGap, queued, edit } = reference;
  return <div data-testid="area-reference">
    <button type="button" ref={toggle} data-testid="area-toggle" style={control} aria-expanded={open} onClick={onToggle}>
      مرجع المنطقة · {number(value)} جنيه للمتر · {open ? 'رجوع للعرض' : 'اتحسب إزاي؟'}
    </button>
    <div>للمراجعة بس · ممكن يجمع إعلانات وصفقات وممكن يشمل نفس العقار. مش احتمال البيع.</div>
    {total !== null && <div>مرجع المساحة · <bdi dir="ltr">{number(value)} × {number(size)} = {number(total)}</bdi> جنيه</div>}
    <div>فرق المطلوب الحالي عن المرجع · {gap === null ? 'مش متاح' : <strong style={{ background: '#edf8f7', color: '#124942' }}>{signed(gap)}٪ {gap > 0 ? 'أعلى' : gap < 0 ? 'أقل' : 'مساوي'}</strong>}</div>
    {storedGap !== gap && <div>القائمة مستنية إعادة الحساب · الفرق المحفوظ {storedGap === null ? 'مش متاح' : <>{signed(storedGap)}٪</>}</div>}
    <div>{queued ? 'في' : 'مش في'} «أعلى من السوق» · لازم الفرق بعد التقريب يبقى ٢٠٫١٪ أو أكتر والعرض لسه ما اتباعش ولا اتسحب.</div>
    {open && <div data-testid="area-audit" style={{ maxHeight: '36vh', overflowY: 'auto' }} tabIndex={0}>
      <div>بناخد سعر المتر لكل سجل بيع مربوط بعقار خلال ١٨٠ يوم. الإجمالي بنقسمه على المساحة، والقيراط على ١٧٥. بنرتّب ونختار القيمة اللي في النص أو متوسط الاتنين اللي في النص.</div>
      {edit && <div>
        {edit.writer ? `تعديل يدوي باسم ${edit.writer}` : 'الكاتب مش محدد'} · وقت بداية السجل المجمّع {timestamp(edit.at)} بتوقيت القاهرة
        <div>السجل ممكن يجمع تعديلات خلال ١٠ دقايق. وقت كل تعديل والقيم اللي في النص مش محفوظين هنا.</div>
        {edit.before === null ? 'قيمة البداية مش متاحة' : edit.before === value
          ? `السعر في أول السجل وآخره واحد: ${number(value)} جنيه للمتر.`
          : `أول السجل: ${number(edit.before)} · آخره: ${number(value)} جنيه للمتر`}
      </div>}
      {!reference.auditAllowed ? <div>تفاصيل الحساب مش متاحة بصلاحياتك.</div> : !audit ?
        <div>سجل الحساب ناقص. اسم التطبيق لوحده مش بيحدد تشغيل بعينه ولا سبب التغيير.</div> : <>
          <div>من {number(audit.priorValue)} لـ {number(value)} جنيه للمتر · {timestamp(audit.at)} بتوقيت القاهرة</div>
          <div>آخر حساب تلقائي محفوظ · <bdi dir="ltr">{audit.version}</bdi> · رقم التشغيل <bdi dir="ltr">{audit.runId}</bdi></div>
          {audit.raw !== null && <div>الوسيط ≈ {number(audit.raw)}، لأقرب جنيه {number(value)}، وبالآلاف <bdi dir="ltr">{((value ?? 0) / 1000).toFixed(1)}k</bdi>.</div>}
          <Inputs rows={audit.inputs} />
          <Inputs rows={audit.departed} />
          {audit.previous ? <>
            <strong>الحساب السابق · {timestamp(audit.previous.at)} · {number(audit.previous.value)} جنيه للمتر</strong>
            <div><bdi>{audit.previous.version} · {audit.previous.runId}</bdi></div>
            <Inputs rows={audit.previous.inputs} />
          </> : <div>مدخلات الحساب السابق مش محفوظة، منقدرش نحدد السبب.</div>}
        </>}
    </div>}
  </div>;
};
