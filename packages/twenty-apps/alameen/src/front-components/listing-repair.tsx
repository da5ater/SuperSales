import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { knownType, missingTypeFacts, typeFacts } from 'src/fields/type-facts';
import { callRoute } from 'src/front-components/app-route';
import { ListingQuestions } from 'src/front-components/listing-questions';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { TypeQuestions } from 'src/front-components/type-questions';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type Checklist, type Fact, type GapOption, parseFact, progressText, type RepairResult } from 'src/vivia/checklist';
import { READINESS_ITEMS, type ReadinessItem } from 'src/vivia/readiness';

const row = { display: 'flex', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', alignItems: 'center', flexWrap: 'wrap', gap: 8 } as const;
const button = { maxWidth: '100%', whiteSpace: 'normal' as const, overflowWrap: 'anywhere' as const, cursor: 'pointer', minHeight: 40, padding: '6px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const inlineGaps = new Set(['PROPERTY_TYPE', 'FLOOR', 'ROOMS', 'FRONTAGE', 'PERMITTED_USE', 'IRRIGATION', 'ROAD_ACCESS']);

const previewText = (text: string, en: boolean) => {
  if (!en) return text;
  const translated = widgetLabel(text, en);
  if (translated !== text) return translated;
  const size = text.match(/^المساحة (?:(\d+(?:\.\d+)?) متر مربع|لسه مش متأكد منها)\.(?: (.+))?$/);
  if (!size) return text;
  const area = size[1] ? 'The size is ' + size[1] + ' m².' : 'The size is not confirmed yet.';
  const floor = size[2];
  const number = floor?.match(/^الدور (\d+)\.$/);
  const detail = !floor ? '' : number ? 'Floor ' + number[1] + '.'
    : floor === 'الشقة أرضي.' ? 'The apartment is on the ground floor.'
    : floor === 'المحل أرضي.' ? 'The shop is on the ground floor.'
    : floor === 'الدور لسه مش متأكد عندي. تحب أتأكد لك، ولا نتكلم فيه وقت المعاينة؟'
      ? 'The floor is not confirmed yet. Should I check or discuss it during the viewing?' : null;
  if (detail === null) return text;
  return <><bdi>{area} {detail}</bdi><br /><bdi>{text}</bdi></>;
};

type Gap = { canUpload?: boolean; field: ReadinessItem; items: GapOption[]; version: string; text: string };
const isMedia = (gap: ReadinessItem) => gap === 'EDITED_VIDEO' || gap === 'FIVE_PHOTOS' || gap.startsWith('SHOT_');

type Draft = { field: Fact; text: string };

export const ListingRepair = ({ listingId, repairKey = listingId, refresh, onSaving, onEditing, onWarning }: {
  listingId: string;
  repairKey?: string;
  refresh?: () => void;
  onEditing?: (editing: boolean) => void;
  onSaving?: (saving: boolean) => void;
  onWarning?: (message: string) => void;
}) => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const labels = {
    propertyType: t('نوع العقار', 'Property type'), floor: t('الدور', 'Floor'), rooms: t('عدد الأوض', 'Room count'),
    frontage: t('عرض الواجهة', 'Frontage'), permittedUse: t('النشاط المسموح', 'Permitted use'),
    irrigation: t('طريقة الري', 'Irrigation'), roadAccess: t('الوصول للطريق', 'Road access'),
  };
  const chooseType = t('اختار نوع العقار', 'Choose a property type');
  const errors = {
    access: t('معندكش صلاحية للمراجعة دي.', 'You do not have permission to review this.'),
    changed: t('البيانات اتغيرت. راجع العرض تاني قبل الحفظ.', 'Details changed. Check the listing again before saving.'),
    paused: t('فيفيا موقوفة. المراجعة مش متاحة دلوقتي.', 'Vivia is paused. Reviews are unavailable.'),
    invalid: t('راجع الرقم وحاول تاني.', 'Check the number and try again.'),
    permissionUnchecked: t('مقدرتش أتأكد من الإذن. حمّل العرض تاني.', 'Could not verify permission. Reload the listing.'),
    savedRelinked: t('اتحفظ على العقار السابق، بس رابط العرض اتغيّر. راجع العقارين قبل أي تعديل تاني.', 'Saved on the previous property, but the listing link changed. Check both properties before editing again.'),
    savedUnchecked: t('اتحفظ التعديل، بس المراجعة فشلت. راجع تاني.', 'Changes saved, but the review failed. Check again.'),
  };
  const [data, setData] = useState<Checklist | null>(null);
  const [confirmation, setConfirmation] = useState<Checklist | null>(null);
  const [withdrawKey, setWithdrawKey] = useState('cancel');
  const [progressive, setProgressive] = useState(false);
  const [draft, renderDraft] = useState<Draft | null>(null);
  const currentDraft = useRef<Draft | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [gap, setGap] = useState<Gap | null>(null);
  const [returnTo, setReturnTo] = useState<{ field: ReadinessItem; key: string }>();
  const pending = useRef(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<ReactNode>('');
  const [failed, setFailed] = useState(false);

  const [recovery, setRecovery] = useState<'verify' | 'conflict' | null>(null);
  const editingAmount = !!gap?.text;
  const editingValue = !!draft || editingAmount;
  useEffect(() => onEditing?.(editingValue), [editingValue, onEditing]);

  // Enter can follow input or Escape before the worker renders either event.
  const setDraft = (next: Draft | null) => {
    currentDraft.current = next;
    renderDraft(next);
  };

  const resetDraft = () => {
    setResetKey(key => key + 1);
    setDraft(null);
  };

  const openMedia = (id: string, repairControl: string) =>
    navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: id }, undefined, { state: { repairListingId: repairKey, repairControl } });

  const request = async (action: 'read' | 'check' | 'save' | 'preview' | 'enableReplies' | 'revokeReplies' | 'withdrawOffer' | 'recoverOffer' | 'options' | 'saveGap' | 'prepareMedia' | 'revokeMedia',
    edit?: Draft, field?: ReadinessItem, choice?: GapOption | number | true) => {
    if (pending.current || (edit && recovery)) return;
    const value = edit && parseFact(edit.field, edit.text);
    if (edit && value === undefined) {
      setFailed(true);
      setMessage(edit.field === 'floor' ? t('اكتب رقم دور صحيح من ٠ وطالع.', 'Enter a whole floor number of 0 or more.') :
        edit.field === 'rooms' ? t('اكتب عدد أوض صحيح من ١ وطالع.', 'Enter a whole number of rooms, at least 1.') :
        edit.field === 'propertyType' ? chooseType : t('اكتب لحد ٢٥٠ حرف.', 'Enter up to 250 characters.'));
      return;
    }
    const permission = action === 'enableReplies' || action === 'revokeReplies' || action === 'withdrawOffer' || action === 'recoverOffer';
    if (permission && (data?.id !== listingId || (action === 'withdrawOffer' && confirmation !== data))) return;
    setConfirmation(null);
    const writing = permission || action === 'save' || action === 'saveGap' || action === 'prepareMedia' || action === 'revokeMedia';
    pending.current = true;
    if (writing) onSaving?.(true);
    setBusy(true);
    setFailed(false);
    setMessage(permission ? t('بحفظ اختيارك…', 'Saving your choice…') : action === 'save' ? t('بحفظ وبراجع…', 'Saving and reviewing…') : t('براجع العرض…', 'Reviewing listing…'));
    try {
      const result = await callRoute<RepairResult>('/listing-repair', {
        listingId, action,
        ...(field && { field, propertyId: data?.propertyId, prior: typeof choice === 'object' ? choice.version ?? gap?.version : gap?.version,
          value: typeof choice === 'object' ? choice.id : choice }),
        ...(permission && {
          prior: data?.limitedReplies, propertyId: data?.propertyId, replyScope: data?.replyScope,
          updatedAt: data?.updatedAt, status: data?.status,
        }),
        ...(action === 'withdrawOffer' && { confirmedName: confirmation?.name, stopMarketingAndReplies: true }),
        ...(edit && { propertyId: data?.property?.id, propertyType: data?.property?.propertyType, field: edit.field, prior: data?.property?.[edit.field], value }),
      });
      if (!result.ok) {
        setFailed(true);
        if (permission) {
          setGap(null);
          setData(null);
          setMessage(result.reason === 'invalid'
            ? t('راجع اسم العرض وأكّد السحب من جديد.', 'Check the offer name and confirm withdrawal again.')
            : errors[result.reason]);
          return;
        }
        if (onWarning && (result.reason === 'savedRelinked' || result.reason === 'savedUnchecked')) {
          onWarning(errors[result.reason]);
          setMessage('');
        } else {
          setMessage(errors[result.reason]);
        }
        if (draft && field === 'EDITED_VIDEO' && action === 'options') {
          setGap(null);
          setRecovery('verify');
        } else if (edit && (result.reason === 'changed' || result.reason === 'savedUnchecked' || result.reason === 'paused')) {
          setRecovery('verify');
          setMessage(errors[result.reason]);
        } else if (result.reason !== 'invalid') {
          setRecovery(null);
          resetDraft();
          setGap(null);
          setData(null);
        }
        return;
      }
      if (action === 'read' && draft && recovery === 'verify') {
        const current = result.checklist.property;
        const original = data?.property;
        setData(result.checklist);
        if (!current || current.id !== original?.id || !result.checklist.editable.includes(draft.field)) {
          resetDraft();
          setRecovery(null);
          setFailed(true);
          setMessage(errors.changed);
        } else if (current[draft.field] === parseFact(draft.field, draft.text)) {
          resetDraft();
          setRecovery(null);
          setMessage(t('✓ القيمة موجودة على العقار.', '✓ The property has this value.'));
          refresh?.();
        } else {
          const changed = current.propertyType !== original.propertyType || current[draft.field] !== original[draft.field];
          setProgressive(false);
          setRecovery(changed ? 'conflict' : null);
          setFailed(true);
          setMessage(changed ? t('القيمة اتغيّرت. الغِ التعديل عشان تشوف القيمة الجديدة.', 'The value changed. Cancel the edit to see the new value.') : t('التعديل لسه مش ظاهر. تقدر تحفظ تاني.', 'Your change is not visible yet. You can save again.'));
        }
        return;
      }
      if (result.options && field === 'EDITED_VIDEO' && currentDraft.current) {
        // The draft must keep the property and prior value it was started against.
        setGap({ ...result.options, field, text: '' });
        setMessage('');
        return;
      }
      resetDraft();
      setRecovery(null);
      setData(result.checklist);
      if (result.options && field) {
        setGap({ ...result.options, field, text: '' });
        setMessage('');
        return;
      }
      if (result.mediaId && field === 'EDITED_VIDEO') {
        setMessage(t('ارفع الفيديو في خانة الملف، وبعدها راجع العرض تاني. هيفضل داخلي.', 'Upload in the File field, then check again. The video stays internal.'));
        await openMedia(result.mediaId, 'repair-preview-upload');
        return;
      }
      setGap(null);
      if (result.mediaId) {
        setMessage(t('ارفع الملف في خانة الملف. لما ترجع راجع العرض واختار الملف اللي عايز تخليه عام.', 'Upload in the File field. When you return, review the listing and choose the file to make public.'));
        await navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: result.mediaId });
        return;
      }
      if (action === 'preview') {
        setMessage(previewText(result.preview ?? '', en));
        return;
      }
      if (permission) {
        setMessage(t('اتحفظ اختيارك.', 'Choice saved.'));
        if (action === 'withdrawOffer' || action === 'recoverOffer') refresh?.();
        return;
      }
      const saved = action === 'revokeMedia' ? t('✓ الفيديو داخلي تاني. ', '✓ Video is internal again. ') : action === 'saveGap' ? t('✓ اتحفظ. ', '✓ Saved. ') : result.saved ? t('✓ اتحفظ على العقار. ', '✓ Saved on property. ') : '';
      setMessage(saved + (action === 'read' ? '' : result.checked ? t('المراجعة تمت.', 'Review complete.') : t('محتاج مراجعة تانية.', 'Review again.')));
      if (action !== 'read') refresh?.();
    } catch {
      setFailed(true);
      if (permission || action === 'revokeMedia' || (field === 'EDITED_VIDEO' && action === 'saveGap')) {
        setGap(null);
        setData(null);
        setMessage(errors.permissionUnchecked);
        return;
      }
      if (action === 'save' || recovery === 'verify') {
        setRecovery('verify');
        setMessage(t('مقدرتش أتأكد من الحفظ. راجع تاني قبل ما تحفظ.', 'Could not confirm the save. Review again before saving.'));
      } else {
        setMessage(t('المراجعة فشلت. حاول تاني.', 'Review failed. Try again.'));
      }
    } finally {
      pending.current = false;
      if (writing) onSaving?.(false);
      setBusy(false);
    }
  };

  useEffect(() => {
    void request('read');
  }, [listingId]);

  const property = data?.property;
  const applicable = typeFacts(property?.propertyType);
  const identified = knownType(property?.propertyType);
  const unanswered = property ? missingTypeFacts(property.propertyType, property) : [];
  const fields: Fact[] = ['propertyType', ...(progressive ? unanswered.slice(0, 1) : applicable)];
  const typeLabel = widgetLabel(PROPERTY_TYPES.find(([key]) => key === property?.propertyType)?.[1] ?? '', en);
  const clipName = (name: string) => name?.trim() || t('فيديو من غير اسم', 'Untitled video');
  const reason = (field: ReadinessItem) => {
    switch (field) {
      case 'PROPERTY': return t('اربط العقار عشان فيفيا تراجع تفاصيله.', 'Link a property so Vivia can check its details.');
      case 'AREA': return t('حدّد المنطقة عشان العميل يعرف مكان العقار.', 'Save the area so buyers know where the property is.');
      case 'PRICE': return t('سجّل السعر المطلوب عشان العميل يقارنه بميزانيته.', 'Save the asking price so buyers can compare it with their budget.');
      case 'SIZE': return t('سجّل المساحة عشان العميل يقارن العروض.', 'Save the size so buyers can compare offers.');
      case 'FINISHING': return t('حدّد التشطيب عشان العميل يقدّر تكلفة التجهيز.', 'Confirm the finish so buyers can estimate work needed.');
      case 'PAPERS': return t('أكد حالة الورق من غير مشاركة المستندات.', 'Confirm the paperwork status without sharing documents.');
      case 'CONFIRMED': return t('أكد مع المالك كل ٣٠ يوم عشان فيفيا تستخدم بيانات حديثة.', 'Confirm with the owner every 30 days so Vivia can use current facts.');
      case 'FIVE_PHOTOS': return t('فيفيا محتاجة ٥ صور عامة مختلفة للعرض.', 'Vivia needs five distinct public photos to show the listing.');
      case 'EDITED_VIDEO': return data?.internalClip === null
        ? t('مفيش فيديو متعدل مرفوع للعرض. ارفعه عشان تراجعه قبل المشاركة.', 'No edited video attached. Upload one to review before sharing.')
        : data?.internalClip !== undefined ? <>{t('داخلي فقط · راجع الفيديو قبل إتاحته للعملاء. ', 'Internal only · Review before allowing customer access. ')}<bdi>{clipName(data.internalClip)}</bdi></>
        : t('الفيديو المتعدل لازم يكون متاح للعملاء.', 'Customers need access to an edited video.');
      default: return t('صورة عامة للجزء ده بتوضح تفاصيل العقار للعميل.', 'A public photo of this view helps buyers inspect the property.');
    }
  };
  const checkedAt = data?.viviaCheckedAt ? new Date(data.viviaCheckedAt) : null;
  const expired = data?.lastConfirmedAt && Date.now() - Date.parse(data.lastConfirmedAt) >= 30 * 86400000;
  const stale = data && ((expired && !data.viviaMissing?.includes('CONFIRMED')) || (data.viviaProgress != null && !checkedAt));
  const missing = data?.viviaMissing ?? [];
  const cancel = (source: 'escape' | 'button') => {
    // The host already restored an editable field on Escape. A second reset
    // could erase what the operator typed while the worker was catching up.
    if (source === 'escape' && !recovery) setDraft(null);
    else resetDraft();
    setRecovery(null);
    if (recovery === 'verify') {
      // Cancelling the draft cannot undo a write whose reply was lost.
      setData(null);
      setGap(null);
      return;
    }
    setMessage('');
    setFailed(false);
  };

  const full = { flexBasis: '100%' };
  const divider = { borderTop: '1px solid #cbd5e1', paddingTop: 10 };
  const withdrawn = data?.status === 'WITHDRAWN';
  const confirming = !!data && confirmation === data;
  const blocked = !property ? t('اربط العقار الأول.', 'Link the property first.')
    : data?.status === 'UNCONFIRMED' ? t('أكد مع المالك وحدّث تاريخ التأكيد وحالة العرض لمتاح.', 'Confirm with the owner, update the confirmation date and mark the offer available.')
    : data?.status === 'SOLD' ? t('العرض اتباع. راجع حالته مع المكتب.', 'This offer is sold. Check its status with the office.')
    : data?.status === 'RESERVED' ? t('العرض محجوز. راجع حالته مع المكتب.', 'This offer is reserved. Check its status with the office.')
    : data?.status !== 'AVAILABLE' ? t('راجع حالة العرض مع المكتب.', 'Check offer availability with the office.')
    : !data?.confirmationFresh ? t('أكد العرض مع المالك وحدّث تاريخ التأكيد.', 'Confirm the offer with the owner and update the confirmation date.')
    : !data.repliesEnabled && data.limitedReplies?.startsWith('on:') ? t('الربط اتغيّر. وقّف فيفيا وراجع العقار قبل تشغيلها.', 'The link changed. Pause Vivia and check the property before enabling replies again.') : null;
  const granted = data?.limitedReplies?.startsWith('on:');
  const activeReplies = data?.repliesEnabled && !blocked;
  const dismiss = (key: string) => {
    setWithdrawKey(key);
    setConfirmation(null);
  };

  return (
    <div dir={dir} data-testid={`listing-repair-${repairKey}`} style={{ direction: dir, display: 'flex', flexDirection: 'column', minWidth: 0, gap: 9, padding: 10, border: '1px solid #94a3b8', borderRadius: 8 }}>
      {data && <div style={{ ...row, lineHeight: 1.45 }}>
        <strong style={{ ...full, fontSize: 18 }}><bdi>{data.name || listingId}</bdi></strong>
        <strong role="status" style={full}>{withdrawn ? t('العرض اتسحب', 'Offer withdrawn')
          : !data.canManageReplies ? t('إذن الرد', 'Reply permission')
          : activeReplies ? t('بترد بالمعلومات المؤكدة', 'Replies with confirmed facts')
          : granted ? t('الردود متعطلة مؤقتًا', 'Replies temporarily blocked') : t('فيفيا موقوفة', 'Vivia is paused')}</strong>
        {withdrawn && <span>{t('التسويق والردود وقفوا للعرض ده بس. العقار والملفات والسجل محفوظين.', 'Marketing and replies stopped for this offer only. The property, files and history are intact.')}</span>}
        {!data.canManageReplies ? <span>{t('اطلب من مسؤول المكتب يراجع إذن الرد وحالة العرض.', 'Ask an office administrator to review reply permission and offer status.')}</span>
          : !withdrawn && <>
            <span style={full}>{activeReplies
              ? t('فيفيا بترد على الأسئلة الواردة بس بمعلومات عامة مؤكدة. مش بتبدأ محادثات.', 'Vivia answers incoming questions using only confirmed public facts. She never starts a conversation.')
              : granted ? t('الإذن لسه موجود. الردود ممكن ترجع تلقائيًا لما السبب يزول. وقّف فيفيا لو عايزها تفضل موقوفة.', 'Permission is still saved. Replies may resume when the issue is resolved. Choose Pause Vivia to keep them off.')
              : t('فيفيا مش هترد حتى لو كمّلت كل البيانات. لو شغّلتها، هترد على الأسئلة الواردة بس بمعلومات عامة مؤكدة.', 'Completing the checklist won’t turn replies on. When enabled, Vivia only answers incoming questions with confirmed public facts.')}</span>
            {blocked && <strong style={full}>{blocked}</strong>}
            {granted ?
              <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('revokeReplies')}>{t('وقّف فيفيا', 'Pause Vivia')}</button> :
              <button type="button" style={button} disabled={busy || editingValue || !!blocked} onClick={() => void request('enableReplies')}>{t('رد بالمعلومات المؤكدة', 'Reply with confirmed facts')}</button>}
            <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('preview')}>{applicable.includes('floor')
            ? t('عاين الرد من غير إرسال: المساحة كام والدور كام؟', 'Preview without sending · What is the size and which floor is it on?')
            : t('عاين الرد من غير إرسال: المساحة كام؟', 'Preview without sending · What is the size?')}</button>
          </>}
      </div>}
      <div style={{ ...row, ...divider }}>
        <strong>{t('تقدم فيفيا', 'Vivia progress')}</strong>
        {data && <bdi dir="ltr">{widgetLabel(progressText(data.viviaProgress, missing, data.viviaReady, property?.propertyType), en)}</bdi>}
        {checkedAt && <span>{t('آخر مراجعة ·', 'Last review ·')} {checkedAt.toLocaleString(locale, { timeZone: 'Africa/Cairo' })}</span>}
        {stale && <strong>{t('⚠ النتيجة قديمة، راجع تاني', '⚠ Outdated result. Check again.')}</strong>}
        <button type="button" style={button} disabled={busy || (editingValue && recovery !== 'verify')} onClick={() => void request(data && !recovery ? 'check' : 'read')}>{t('راجع تاني', 'Check again')}</button>
        {!(failed && draft) && <span role={failed ? 'alert' : 'status'}><bdi>{message}</bdi></span>}
      </div>
      {editingValue && !recovery && <span role="status" style={{ visibility: busy ? 'hidden' : 'visible' }}>{t('احفظ التعديل أو الغيه الأول. زر Escape بيلغي التعديل.', 'Save or cancel the edit first. Press Escape to cancel.')}</span>}
      {property && (
        <div style={row}>
          <strong>{t('تفاصيل العقار', 'Property details')}</strong>
          {identified && unanswered.length > 0 && <span>{typeLabel} · {t('كمّل التفاصيل الناقصة عشان فيفيا تجاوب من بيانات محفوظة.', 'Complete the missing details so Vivia can answer from saved facts.')}</span>}
          <button type="button" style={button} data-testid="repair-progressive"  aria-pressed={progressive}
            disabled={busy || editingValue} onClick={() => setProgressive(!progressive)}>
            {progressive ? t('كل التفاصيل', 'Show all details') : t('الناقص سؤال بسؤال', 'One missing detail at a time')}
          </button>
          <span role="status">{!identified ? chooseType : unanswered.length ? t('ناقص ' + unanswered.length, unanswered.length + ' missing')
            : t('تفاصيل النوع كاملة', 'Type details complete')}</span>
        </div>
      )}
      {property && data && fields.map((field) => {
        const numeric = field === 'floor' || field === 'rooms';
        const editing = draft?.field === field;
        const text = editing ? draft.text : String(property[field] ?? '');
        const disabled = editingAmount || !data.editable.includes(field) || (!!draft && !editing);
        const save = () => {
          const latest = currentDraft.current;
          if (latest?.field === field && !busy) void request('save', latest);
        };
        const change = (event: unknown) => {
          const next = readSerializedValue(event);
          if (!busy && !recovery && next !== undefined) setDraft({ field, text: next });
        };
        return (
          <div key={field} style={row}>
            {numeric && unanswered.includes(field) && data.editable.includes(field) &&
              <button type="button" style={button} data-testid={`repair-jump-${field}`} disabled={busy || disabled || !!recovery}>
                {field === 'floor' ? t('كمّل الدور', 'Enter floor') : t('كمّل عدد الأوض', 'Enter room count')}
              </button>}
            <label style={row} data-testid={editing && (text !== String(property[field] ?? '') || recovery || busy) ? 'repair-draft' : undefined}>
              {(field === 'propertyType' ? !identified : unanswered.includes(field)) ? t('○ ناقص ', '○ Missing ') : '✓ '}{labels[field]}
              {field === 'propertyType' ? (
                <select data-testid="repair-propertyType" value={text} disabled={disabled || busy || !!recovery}
                  style={{ direction: 'inherit', color: '#1f2937', background: '#fff', padding: 5, font: 'inherit', maxWidth: '100%', minWidth: 0 }}
                  onChange={change} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) cancel('button'); }}>
                  {!identified && <option value="" disabled>{chooseType}</option>}
                  {PROPERTY_TYPES.map(([key, label]) => <option key={key} value={key}>{widgetLabel(label, en)}</option>)}
                </select>
              ) : <input
                dir={numeric ? 'ltr' : 'auto'} inputMode={numeric ? 'numeric' : 'text'} data-testid={`repair-${field}`} value={text}
                data-escape-value={String(property[field] ?? '')} data-reset-key={String(resetKey)}
                style={{ direction: numeric ? 'ltr' : 'inherit', unicodeBidi: 'plaintext', minWidth: 0, background: '#fff', color: '#1f2937', width: numeric ? 75 : 180, minHeight: 40, maxWidth: '100%', boxSizing: 'border-box', border: '1px solid #94a3b8', borderRadius: 4, padding: 5, font: 'inherit' }}
                readOnly={busy || !!recovery} disabled={disabled}
                onClick={change}
                onInput={change} onChange={change}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !busy) cancel('escape');
                  if (event.key === 'Enter') save();
                }}
              />}
            </label>
            {!data.editable.includes(field) && <span>{t('معندكش صلاحية تعديل الخانة دي.', 'You do not have permission to edit this field.')}</span>}
            {field === 'floor' && unanswered.includes('floor') && <span>{t('العميل محتاج يعرف هيعاين في أي دور.', 'Tell buyers which floor they will visit.')}</span>}
            {field === 'rooms' && unanswered.includes('rooms') && <span>{t('ساعد العميل يعرف لو العقار يناسب أسرته.', 'Help buyers check if the property fits their family.')}</span>}
            {field === 'floor' && <span>{t('٠ = أرضي', '0 = ground floor')}</span>}
            {editing && failed && <span role="alert">{message}</span>}
            {editing && <>
              {field === 'propertyType' && <span>{t('تغيير نوع العقار المرتبط بيحافظ على الإجابات.', 'Changing the property type keeps its answers.')}</span>}
              <button type="button" data-testid="repair-save" style={button} disabled={busy || !!recovery} onClick={save}>
                {text.trim() ? t('حفظ', 'Save') : t('مسح القيمة', 'Clear value')}
              </button>
              <button type="button" data-testid="repair-cancel" style={button} disabled={busy} onClick={() => cancel('button')}>{t('إلغاء', 'Cancel')}</button>
            </>}
          </div>
        );
      })}
      {data && READINESS_ITEMS.map(([gapKey, label]) => {
        if (!missing.includes(gapKey) || inlineGaps.has(gapKey)) return null;
        const active = gap?.field === gapKey;
        const media = isMedia(gapKey);
        const video = gapKey === 'EDITED_VIDEO';
        const needsProperty = !property && ['AREA', 'SIZE', 'FINISHING', 'PAPERS'].includes(gapKey);
        const amount = active ? parseFact('rooms', gap.text) : null;
        // The remote host does not forward autoFocus. On Escape keep the focused
        // button mounted and turn it back into this gap's opener.
        const numeric = gapKey === 'PRICE' || gapKey === 'SIZE';
        const returned = !active && returnTo?.field === gapKey ? returnTo.key : undefined;
        const opener = !active && returned && returned !== 'amount' ? returned : 'toggle';
        const closeGap = (key: string) => {
          setReturnTo({ field: gapKey, key });
          setGap(null);
        };
        const controls: { key: string; text: ReactNode; click: () => void; clip?: GapOption }[] = [{
          key: opener,
          text: video && data.internalClip != null
            ? (active ? t('إقفل مراجعة الفيديو المتعدل', 'Close edited video review') : t('راجع الفيديو المتعدل', 'Review edited video'))
            : (active ? t('إقفل', 'Close') : '○') + ' ' + widgetLabel(label, en) + (needsProperty ? t(' · اربط العقار الأول', ' · Link a property first') : ''),
          click: () => { if (active) closeGap('toggle'); else void request('options', undefined, needsProperty ? 'PROPERTY' : gapKey); },
        }];
        if (active) {
          if (media && gap.canUpload) controls.push({ key: 'upload', text: gapKey === 'EDITED_VIDEO' ? t('ارفع فيديو متعدل', 'Upload edited video') : t('ضيف صورة للعرض', 'Add listing photo'),
            click: () => void request('prepareMedia', undefined, gapKey) });
          for (const item of gap.items) {
            if (media) controls.push({ key: 'review-' + item.id, clip: video ? item : undefined, text: <>{t('راجع ', 'Review ')}<bdi>{video ? clipName(item.name) : item.name || t('الملف', 'file')}</bdi>{!item.usable && t(' · محتاج ملف وبصمة', ' · File and fingerprint required')}</>,
              click: () => video ? void openMedia(item.id, 'repair-review-' + item.id) : void navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: item.id }) });
            if (!media || item.usable) controls.push({ key: 'save-' + item.id, text: media ? <>{t('خلي الملف عام لفيفيا', 'Make file public for Vivia')} · <bdi>{video ? clipName(item.name) : item.name}</bdi></> : gapKey === 'FINISHING' || gapKey === 'PAPERS' ? widgetLabel(item.name, en) : <bdi>{item.name}</bdi>,
              click: () => void request('saveGap', undefined, gapKey, item) });
          }
          if (numeric) controls.push({ key: 'save-amount', text: t('حفظ', 'Save'),
            click: () => void request('saveGap', undefined, gapKey, amount ?? undefined) });
          if (gapKey === 'CONFIRMED') controls.push({ key: 'confirm', text: t('المالك أكّد لي العرض دلوقتي', 'The owner just confirmed this listing with me'),
            click: () => void request('saveGap', undefined, gapKey, true) });
        }
        const elements = controls.flatMap((control) => {
          const action = <button type="button" key={control.key} style={button}
          data-testid={!video ? undefined : control.key === opener ? (active ? 'repair-preview-close' : 'repair-preview-open')
            : control.key === 'upload' ? 'repair-preview-upload' : 'repair-' + control.key}
          disabled={busy || (!!draft && (!video || !!recovery || (control.key !== opener && !control.clip))) || (editingAmount && !active) || (active && control.key === 'save-amount' && !amount)}
          aria-expanded={control.key === opener ? active : undefined} onClick={control.click}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && active && !busy) closeGap(control.key);
          }}>{control.text}</button>;
          const { clip } = control;
          if (!clip) return [action];
          return [action, <div key={'preview-' + clip.id} style={{ ...row, flexBasis: '100%' }}>
              {clip.previewUrl && <video data-testid="repair-preview-player" src={clip.previewUrl} controls playsInline preload="metadata"
                style={{ width: '100%', maxWidth: 480, maxHeight: 270, background: '#111' }} />}
              {clip.usable && <span>{t('داخلي فقط. السماح هيخلّي الفيديو متاح لعملاء العرض ده. مفيش إرسال أو نشر.', 'Internal only. Allowing access makes this video available to customers of this listing. Nothing is sent or posted.')}</span>}
            </div>];
        });
        if (numeric && (active || returned === 'amount')) elements.splice(1, 0, <label key="amount" style={row} data-testid={active && editingAmount ? 'repair-draft' : undefined}>
          {gapKey === 'PRICE' ? t('السعر المطلوب بالجنيه', 'Asking price in EGP') : t('المساحة بالمتر', 'Size in m²')}
          <input dir="ltr" inputMode="numeric" style={{ direction: 'ltr', color: '#1f2937', background: '#fff' }} value={active ? gap.text : ''} readOnly={busy || !active}
            disabled={!!draft || (editingAmount && !active)} placeholder={active ? '' : t('اضغط للتعديل', 'Click to edit')}
            onClick={() => { if (!active && !busy) void request('options', undefined, gapKey); }}
            onKeyDown={(event) => {
              if (busy) return;
              if (event.key === 'Escape' && active) closeGap('amount');
              if (event.key === 'Enter' && !active) void request('options', undefined, gapKey);
              else if (event.key === 'Enter' && amount) void request('saveGap', undefined, gapKey, amount);
            }}
            onInput={(event) => { if (active && !busy) setGap({ ...gap, text: readSerializedValue(event) ?? '' }); }} />
        </label>);
        return (
          <div key={gapKey} style={row} data-testid={active && video ? 'repair-preview' : undefined}>
            <span style={{ flexBasis: '100%' }}>{reason(gapKey)}</span>
            {active && media && !gap.canUpload && <span role="status" style={{ flexBasis: '100%' }}>
              {!gap.items.length && t('مفيش ملف مناسب على العرض ده دلوقتي. ', 'No suitable file on this listing yet. ')}
              {t('رفع ملف جديد محتاج حد عنده صلاحية الرفع. بعد ما يرفعه، اقفل الناقص وافتحه تاني.', 'Someone with upload permission must add the file. Then close and reopen this item.')}
            </span>}
            {active && media && !video && (gap.canUpload || gap.items.length > 0) && <span style={{ flexBasis: '100%' }}>{t('اختار ملف من العرض ده. خليه عام بس لو راجعته ومسموح للعميل يشوفه. ده مش بينشر بوست.', 'Choose a file from this listing. Make it public only after review and with permission to show customers. This does not publish a post.')}</span>}
            {elements}
            {active && !gap.items.length && ['AREA', 'PROPERTY'].includes(gapKey) && <span>{t('مفيش اختيارات متاحة دلوقتي.', 'No choices available right now.')}</span>}
          </div>
        );
      })}
      {data?.publicClips?.map(clip => <div key={clip.id} style={row}>
        <strong><bdi>{clipName(clip.name)}</bdi></strong>
        <span>{t('متاح للعملاء. إلغاء الإذن هيرجّع الفيديو داخلي للعرض ده.', 'Customers can view this video. Revoking access makes it internal again.')}</span>
        <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('revokeMedia', undefined, 'EDITED_VIDEO', clip)}>
          {t('إلغاء إذن العملاء', 'Revoke customer access')}
        </button>
      </div>)}
      {identified && property?.propertyType && <TypeQuestions key={listingId + property.id + property.propertyType} propertyId={property.id} listingId={listingId} propertyType={property.propertyType} />}
      {data?.canManageReplies && <ListingQuestions propertyType={property?.propertyType} key={listingId + property?.id + property?.propertyType + data.limitedReplies} listingId={listingId} revision={data.limitedReplies} disabled={busy || editingValue} onSaving={onSaving} />}
      {data?.canManageReplies && (withdrawn || data.status === 'AVAILABLE') && <div style={{ ...row, ...divider, lineHeight: 1.45 }}>
        <strong style={full}>{t('تسويق العرض', 'Offer marketing')} · <bdi>{data.name || listingId}</bdi></strong>
        {!data.canChangeStatus ? <span>{t('اطلب من مسؤول المكتب يغيّر حالة العرض.', 'Ask an office administrator to change the offer status.')}</span>
          : !property || !data.name?.trim() ? <span>{t('راجع اسم العرض واربط العقار الأول.', 'Check the offer name and link the property first.')}</span>
          : withdrawn ? <>
            <span>{t('العرض هيرجع محتاج تأكيد، من غير نشر أو ردود. راجع المالك قبل ما تغيّر الحالة لمتاح.', 'Restoring leaves the offer unconfirmed, with no publishing or replies. Confirm with the owner before marking it available.')}</span>
            <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('recoverOffer')}>{t('رجّع العرض وفيفيا موقوفة', 'Restore with Vivia paused')}</button>
          </> : <>
            <span style={full} role="status">{confirming
              ? <>{t('تسحب ', 'Withdraw ')}<bdi>{data.name}</bdi>{t('؟ التسويق وردود فيفيا هيقفوا للعرض ده بس. العقار والملفات والسجل وأي عروض تانية هيفضلوا زي ما هم.', '? This stops marketing and Vivia’s replies for this offer only. The property, files, history and any other offers stay unchanged.')}</>
              : t('العرض متاح للمكتب. إيقاف فيفيا مش بيسحبه. السحب بيوقف التسويق والردود للعرض ده بس.', 'This offer stays available when Vivia is paused. Withdrawal stops marketing and replies for this offer only.')}</span>
            {/* Keep the focused button mounted when it becomes Cancel or Escape closes confirmation. */}
            {(confirming ? [withdrawKey, withdrawKey === 'cancel' ? 'confirm' : 'cancel'] : [withdrawKey]).map(key => {
              const confirm = confirming && key !== withdrawKey;
              return <button key={key} type="button" disabled={busy || (editingValue && (!confirming || confirm))}
                style={confirm ? { ...button, color: '#fff', background: '#a5211a', border: '1px solid #a5211a' }
                  : confirming ? button : { ...button, color: '#991b1b', background: '#fff', border: '1px solid #ef9999' }}
                onKeyDown={event => { if (event.key === 'Escape' && confirming && !busy) dismiss(key); }}
                onClick={() => {
                  if (!confirming) setConfirmation(data);
                  else if (confirm) void request('withdrawOffer');
                  else dismiss(key);
                }}>
                {!confirming ? t('اسحب العرض ده', 'Withdraw this offer') : confirm ? t('أكّد السحب', 'Confirm withdrawal') : t('إلغاء', 'Cancel')}
              </button>;
            })}
          </>}
      </div>}
    </div>
  );
};
