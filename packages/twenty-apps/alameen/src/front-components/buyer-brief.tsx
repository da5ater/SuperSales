import { useState } from 'react';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type callBrief } from 'src/pricing/brief';
import { type Sources } from 'src/pricing/read';

type Brief = ReturnType<typeof callBrief>;
const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 6 });
const control = { cursor: 'pointer', font: 'inherit', minHeight: 44, borderRadius: 6, padding: '6px 10px', border: '1px solid #62877e', color: '#14534a', background: '#fff' };
const active = { ...control, color: '#fff', background: '#10594f' };

export const SpokenAnswer = ({ listing, brief, question }: { question?: string; listing: Sources['listing']; brief: Brief }) => {
  const { t } = useOfficeLanguage();
  const { check, ask } = brief;
  const rent = listing.dealType === 'RENT';
  const reasons = {
    access: t('راجع توفر العرض مع حد عنده صلاحية مراجعة العقود.', 'Confirm availability with someone who can review contracts.'),
    conflict: t('العرض متاح في السجل وفيه عقد أو صفقة تمت. راجع التوفر مع المالك قبل ما توعد العميل.', 'The offer says available, but a signed or closed deal is on file. Check availability with the owner.'),
    status: t('العرض مش متأكد إنه متاح. راجع حالته قبل ما تقول سعر.', 'Check the offer status before quoting. It is not confirmed available.'),
    confirmation: t('راجع تاريخ آخر تأكيد والسعر مع المالك.', 'Check the last confirmation date and price with the owner.'),
    property: t('راجع العقار المرتبط بالعرض ونوعه.', 'Check which property this offer covers and its saved type.'),
    price: t('اتأكد من السعر المطلوب والعملة مع المالك.', 'Confirm the asking amount and currency with the owner.'),
  };
  const viewing = question && /\bviewing\b|معاين|نعاين|أعاين|تعاين/i.test(question);
  const say = check === 'conflict' ? t('هتأكد من المالك إن العرض لسه متاح.', 'I’ll check with the owner whether this offer is still available.')
    : check || !ask ? t('هراجع تفاصيل العرض وأرجع لحضرتك.', 'I’ll check the offer and get back to you.')
    : rent ? t('الإيجار المطلوب ' + number(ask) + ' جنيه في الشهر.', 'The asking rent is EGP ' + number(ask) + ' per month.')
    : t('المطلوب في البيع ' + number(ask) + ' جنيه.', 'The asking price is EGP ' + number(ask) + '.');
  return <div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, background: '#103e37', color: '#fff', padding: 16, borderRadius: 12 }}>
      <div style={{ flex: '1.3 1 220px' }}>
        <div style={{ color: '#b6e9db' }}>{t('قول للعميل', 'Say to the buyer')}</div>
        <strong data-testid="brief-say" style={{ display: 'block', fontSize: 'clamp(18px, 1.2em, 22px)' }}>{say}</strong>
      </div>
      <div style={{ flex: '1 1 185px' }}>
        <div style={{ color: '#b6e9db' }}>{t('وبعدين اسأل', 'Then ask')}</div>
        <strong data-testid="brief-question" style={{ display: 'block', fontSize: 17 }}>
        {viewing ? t('لو العرض متاح، لسه تحب تعاينه؟', 'If it’s available, would you still like a viewing?')
          : check ? t('إمتى يناسبك أكلمك بعد ما أتأكد؟', 'When can I call you back after I check?')
          : rent ? t('تحب تبدأ الإيجار إمتى؟', 'When would you want to move in?')
          : t('السعر ده مناسب لميزانيتك؟', 'Does that fit your budget?')}
        </strong>
      </div>
    </div>
    <div style={{ marginBlock: 10 }}><strong>{t('للمكتب بس', 'Office only')}</strong>
      {question && <div>{t('سؤال العميل · ', 'Buyer’s question · ')}<bdi>{question}</bdi></div>}
    </div>
    {check && <div style={{ padding: 8, color: '#793805', background: '#fff5e6' }}>{reasons[check]}</div>}
  </div>;
};

export const SavedType = ({ home }: { home: NonNullable<Sources['home']> }) => {
  const { en, t } = useOfficeLanguage();
  const label = PROPERTY_TYPES.find(([key]) => key === home.propertyType)?.[1];
  return <div>
    {t('النوع المسجّل · ', 'Saved type · ')}<strong>{label ? widgetLabel(label, en) : t('مش معروف', 'Unknown')}</strong>
    {home.propertyType === 'AGRICULTURAL_LAND' && <div>
      {t('أسئلة الري والطريق بسبب نوع الأرض المسجّل، حتى لو الاسم فيه شقة. راجع النوع في تبويب فيفيا في العرض. اختار النوع الصحيح واضغط حفظ لتأكيده. الأسئلة هتتغير والإجابات القديمة هتفضل محفوظة.',
        'Irrigation and road questions follow the saved land type, even if the name says flat. Review Property type on the offer’s Vivia tab. Select the correct type and choose Save to confirm. Questions change and existing answers are kept.')}
    </div>}
  </div>;
};

export const Terms = ({ listing }: { listing: Sources['listing'] }) => {
  const { t } = useOfficeLanguage();
  const { downPaymentPercent, installmentYears, negotiable } = listing;
  const sale = listing.dealType === 'SALE';
  const terms = [
    sale && downPaymentPercent === null && t('بدون تقسيط', 'No installments'),
    sale && downPaymentPercent != null && t('مقدم ' + number(downPaymentPercent * 100) + '٪', number(downPaymentPercent * 100) + '% down'),
    sale && downPaymentPercent != null && installmentYears != null && installmentYears > 0 && t('تقسيط على ' + installmentYears + ' سنة', 'Installments over ' + installmentYears + ' years'),
    negotiable === true && t('قابل للتفاوض', 'Negotiable'),
  ].filter(Boolean);
  return <div>{terms.length ? terms.join(' · ') : t('شروط الدفع مش متاحة. راجعها مع المالك.', 'Payment terms unavailable. Check with the owner.')}</div>;
};

export const PriceHelp = () => {
  const { t } = useOfficeLanguage();
  const [mode, setMode] = useState<'off' | 'preview' | 'pinned'>('off');
  const preview = () => setMode((state) => state === 'off' ? 'preview' : state);
  const leave = () => setMode((state) => state === 'preview' ? 'off' : state);
  return <div style={{ marginBlock: 8 }}>
    <button type="button" data-testid="brief-help" style={control} aria-expanded={mode !== 'off'}
      onMouseEnter={preview} onFocus={preview} onMouseLeave={leave} onBlur={leave}
      onKeyDown={(event) => { if (event.key === 'Escape') setMode('off'); }}
      onClick={() => setMode(mode === 'pinned' ? 'off' : 'pinned')}>
      {t('إيه معنى الأسعار دي؟', 'What do these prices mean?')}
    </button>
    {mode !== 'off' && <div data-testid="brief-hint" role="status">
      {t('المطلوب هو سعر العرض. العقد فيه المبلغ اللي الطرفين وقّعوا عليه. مرجع المنطقة تقدير من سعر المتر وممكن يشمل العقار ده. اللي جاب العرض هو اللي عرّف المكتب بيه.',
        'The ask comes from the offer. A signed amount comes from a contract. The area reference estimates a total from the local rate and can include this property. The introducer brought the offer to the office.')}
    </div>}
  </div>;
};

export const SourceSwitch = ({ area, change }: { area: boolean; change: (area: boolean) => void }) => {
  const { t } = useOfficeLanguage();
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
    <button type="button" data-testid="brief-signed" aria-pressed={!area} style={area ? control : active} onClick={() => change(false)}>{t('العقد الموقّع', 'Signed contract')}</button>
    <button type="button" data-testid="brief-area" aria-pressed={area} style={area ? active : control} onClick={() => change(true)}>{t('مرجع المنطقة', 'Area reference')}</button>
  </div>;
};

export const Difference = ({ delta, area }: { delta: number; area: boolean }) => {
  const { t } = useOfficeLanguage();
  const direction = delta > 0 ? t('أعلى', 'higher') : delta < 0 ? t('أقل', 'lower') : t('مساوي', 'equal');
  return <div role="status" data-testid="price-difference" style={{ marginBlock: 8, padding: 10, borderRadius: 6, background: '#e2f3ed', color: '#104d41' }}>
    {area ? t('المطلوب مقارنة بمرجع المساحة', 'Ask vs. area reference') : t('المطلوب مقارنة بالعقد الموقّع', 'Ask vs. signed amount')}
    {' · '}<strong>{direction} · <bdi dir="ltr">{delta > 0 ? '+' : ''}{number(delta)}</bdi> {t('جنيه', 'EGP')}</strong>
    {area && t(' · مش سعر بيع مؤكد', ' · This estimate does not confirm a sale.')}
  </div>;
};
