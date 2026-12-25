import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { ListingQuestions } from 'src/front-components/listing-questions';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type Checklist, type Fact, type GapOption, parseFact, progressText, type RepairResult } from 'src/vivia/checklist';
import { READINESS_ITEMS, type ReadinessItem } from 'src/vivia/readiness';

const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 } as const;
const button = { cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };

type Gap = { canUpload?: boolean; field: ReadinessItem; items: GapOption[]; version: string; text: string };
const isMedia = (gap: ReadinessItem) => gap === 'EDITED_VIDEO' || gap === 'FIVE_PHOTOS' || gap.startsWith('SHOT_');

type Draft = { field: Fact; text: string };

export const ListingRepair = ({ listingId, refresh, onSaving, onEditing, onWarning }: {
  listingId: string;
  refresh?: () => void;
  onEditing?: (editing: boolean) => void;
  onSaving?: (saving: boolean) => void;
  onWarning?: (message: string) => void;
}) => {
  const { en, t, dir, locale } = useOfficeLanguage();
  const labels = { floor: t('الدور', 'Floor'), rooms: t('عدد الأوض', 'Room count') };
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
  const [draft, renderDraft] = useState<Draft | null>(null);
  const currentDraft = useRef<Draft | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [gap, setGap] = useState<Gap | null>(null);
  const [returnTo, setReturnTo] = useState<{ field: ReadinessItem; key: string }>();
  const pending = useRef(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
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

  const request = async (action: 'read' | 'check' | 'save' | 'preview' | 'enableReplies' | 'revokeReplies' | 'options' | 'saveGap' | 'prepareMedia',
    edit?: Draft, field?: ReadinessItem, choice?: GapOption | number | true) => {
    if (pending.current || (edit && recovery)) return;
    const value = edit && parseFact(edit.field, edit.text);
    if (edit && value === undefined) {
      setFailed(true);
      setMessage(edit.field === 'floor' ? t('اكتب رقم دور صحيح من ٠ وطالع.', 'Enter a whole floor number of 0 or more.') : t('اكتب عدد أوض صحيح من ١ وطالع.', 'Enter a whole number of rooms, at least 1.'));
      return;
    }
    const permission = action === 'enableReplies' || action === 'revokeReplies';
    const writing = permission || action === 'save' || action === 'saveGap' || action === 'prepareMedia';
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
        ...(permission && { prior: data?.limitedReplies, propertyId: data?.propertyId }),
        ...(edit && { propertyId: data?.property?.id, field: edit.field, prior: data?.property?.[edit.field], value }),
      });
      if (!result.ok) {
        setFailed(true);
        if (onWarning && (result.reason === 'savedRelinked' || result.reason === 'savedUnchecked')) {
          onWarning(errors[result.reason]);
          setMessage('');
        } else {
          setMessage(errors[result.reason]);
        }
        if (result.reason !== 'invalid') {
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
          const changed = current[draft.field] !== original[draft.field];
          setRecovery(changed ? 'conflict' : null);
          setFailed(true);
          setMessage(changed ? t('القيمة اتغيّرت. الغِ التعديل عشان تشوف القيمة الجديدة.', 'The value changed. Cancel the edit to see the new value.') : t('التعديل لسه مش ظاهر. تقدر تحفظ تاني.', 'Your change is not visible yet. You can save again.'));
        }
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
      setGap(null);
      if (result.mediaId) {
        setMessage(t('ارفع الملف في خانة الملف. لما ترجع راجع العرض واختار الملف اللي عايز تخليه عام.', 'Upload in the File field. When you return, review the listing and choose the file to make public.'));
        await navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: result.mediaId });
        return;
      }
      if (action === 'preview') {
        setMessage(widgetLabel(result.preview ?? '', en));
        return;
      }
      if (permission) {
        setMessage(result.checklist.repliesEnabled ? t('✓ الردود المحدودة شغّالة.', '✓ Limited replies enabled.') : t('✓ اتلغى الإذن.', '✓ Permission revoked.'));
        return;
      }
      const saved = action === 'saveGap' ? t('✓ اتحفظ. ', '✓ Saved. ') : result.saved ? t('✓ اتحفظ على العقار. ', '✓ Saved on property. ') : '';
      setMessage(saved + (action === 'read' ? '' : result.checked ? t('المراجعة تمت.', 'Review complete.') : t('محتاج مراجعة تانية.', 'Review again.')));
      if (action !== 'read') refresh?.();
    } catch {
      setFailed(true);
      if (permission) {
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

  return (
    <div dir={dir} data-testid={`listing-repair-${listingId}`} style={{ direction: dir, display: 'flex', flexDirection: 'column', gap: 9, padding: 10, border: '1px solid #94a3b8', borderRadius: 8 }}>
      <div style={row}>
        <strong>{t('تقدم فيفيا', 'Vivia progress')}</strong>
        {data && <bdi dir="ltr">{widgetLabel(progressText(data.viviaProgress, missing, data.viviaReady), en)}</bdi>}
        {checkedAt && <span>{t('آخر مراجعة ·', 'Last review ·')} {checkedAt.toLocaleString(locale, { timeZone: 'Africa/Cairo' })}</span>}
        {stale && <strong>{t('⚠ النتيجة قديمة، راجع تاني', '⚠ Outdated result. Check again.')}</strong>}
        <button type="button" style={button} disabled={busy || (editingValue && recovery !== 'verify')} onClick={() => void request(data && !recovery ? 'check' : 'read')}>{t('راجع تاني', 'Check again')}</button>
        <span role={failed ? 'alert' : 'status'}><bdi>{message}</bdi></span>
      </div>
      {editingValue && !busy && !recovery && <span role="status">{t('احفظ التعديل أو الغيه الأول. زر Escape بيلغي التعديل.', 'Save or cancel the edit first. Press Escape to cancel.')}</span>}
      {data?.canManageReplies && (
        <div style={row}>
          <strong>{data.repliesEnabled ? t('✓ الردود المحدودة مفعّلة', '✓ Limited replies enabled') : data.limitedReplies?.startsWith('on:') ? t('الإذن متوقف بسبب تغيير العقار', 'Permission paused because the property changed') : t('الردود المحدودة مقفولة', 'Limited replies disabled')}</strong>
          <span>{t('للعرض ده بس، فيفيا ترد على اللي بيسأل بالمعلومات العامة المؤكدة بس. من غير ما تبدأ تواصل أو تغيّر التقدم.', 'For this listing, Vivia can answer questions using confirmed public information only. It will not initiate contact or change progress.')}</span>
          {data.limitedReplies?.startsWith('on:') ? (
            <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('revokeReplies')}>{t('إلغاء الردود المحدودة', 'Disable limited replies')}</button>
          ) : (
            <button type="button" style={button} disabled={busy || editingValue || !property} onClick={() => void request('enableReplies')}>{t('كمّل بردود محدودة', 'Continue with limited replies')}</button>
          )}
          <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('preview')}>{t('عاين الرد من غير إرسال: المساحة كام والدور كام؟', 'Preview without sending · What is the size and which floor is it on?')}</button>
        </div>
      )}
      {property && data && (['floor', 'rooms'] as const).map((field) => {
        const editing = draft?.field === field;
        const text = editing ? draft.text : String(property[field] ?? '');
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
            <label style={row} data-testid={editing && (text !== String(property[field] ?? '') || recovery || busy) ? 'repair-draft' : undefined}>
              {property[field] == null ? t('○ ناقص ', '○ Missing ') : '✓ '}{labels[field]}
              <input
                dir="ltr" inputMode="numeric" data-testid={`repair-${field}`} value={text}
                data-escape-value={String(property[field] ?? '')} data-reset-key={String(resetKey)}
                style={{ background: '#fff', color: '#1f2937', width: 75, border: '1px solid #94a3b8', borderRadius: 4, padding: 5, font: 'inherit' }}
                readOnly={busy || !!recovery} disabled={editingAmount || !data.editable.includes(field) || (!!draft && !editing)}
                onClick={change}
                onInput={change} onChange={change}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !busy) cancel('escape');
                  if (event.key === 'Enter') save();
                }}
              />
            </label>
            {!data.editable.includes(field) && <span>{t('معندكش صلاحية تعديل الخانة دي.', 'You do not have permission to edit this field.')}</span>}
            {field === 'floor' && <span>{t('٠ = أرضي', '0 = ground floor')}</span>}
            {editing && <>
              <button type="button" style={button} disabled={busy || !!recovery} onClick={save}>{text.trim() ? t('حفظ', 'Save') : t('مسح القيمة', 'Clear value')}</button>
              <button type="button" style={button} disabled={busy} onClick={() => cancel('button')}>{t('إلغاء', 'Cancel')}</button>
            </>}
          </div>
        );
      })}
      {data && READINESS_ITEMS.map(([gapKey, label]) => {
        if (!missing.includes(gapKey) || gapKey === 'FLOOR' || gapKey === 'ROOMS') return null;
        const active = gap?.field === gapKey;
        const media = isMedia(gapKey);
        const needsProperty = !property && ['AREA', 'SIZE', 'FINISHING', 'PAPERS'].includes(gapKey);
        const amount = active ? parseFact('rooms', gap.text) : null;
        // The remote host does not forward autoFocus. On Escape keep the focused
        // button mounted and turn it back into this gap's opener.
        const numeric = gapKey === 'PRICE' || gapKey === 'SIZE';
        const returned = !active && returnTo?.field === gapKey ? returnTo.key : undefined;
        const opener = returned && returned !== 'amount' ? returned : 'toggle';
        const closeGap = (key: string) => {
          setReturnTo({ field: gapKey, key });
          setGap(null);
        };
        const controls: { key: string; text: ReactNode; click: () => void }[] = [{
          key: opener,
          text: (active ? t('إقفل', 'Close') : '○') + ' ' + widgetLabel(label, en) + (needsProperty ? t(' · اربط العقار الأول', ' · Link a property first') : ''),
          click: () => { if (active) closeGap('toggle'); else void request('options', undefined, needsProperty ? 'PROPERTY' : gapKey); },
        }];
        if (active) {
          if (media && gap.canUpload) controls.push({ key: 'upload', text: gapKey === 'EDITED_VIDEO' ? t('ارفع فيديو متعدل', 'Upload edited video') : t('ضيف صورة للعرض', 'Add listing photo'),
            click: () => void request('prepareMedia', undefined, gapKey) });
          for (const item of gap.items) {
            if (media) controls.push({ key: 'review-' + item.id, text: <>{t('راجع ', 'Review ')}<bdi>{item.name || t('الملف', 'file')}</bdi>{!item.usable && t(' · محتاج ملف وبصمة', ' · File and fingerprint required')}</>,
              click: () => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: item.id }) });
            if (!media || item.usable) controls.push({ key: 'save-' + item.id, text: media ? t('خلي الملف عام لفيفيا', 'Make file public for Vivia') : gapKey === 'FINISHING' || gapKey === 'PAPERS' ? widgetLabel(item.name, en) : <bdi>{item.name}</bdi>,
              click: () => void request('saveGap', undefined, gapKey, item) });
          }
          if (numeric) controls.push({ key: 'save-amount', text: t('حفظ', 'Save'),
            click: () => void request('saveGap', undefined, gapKey, amount ?? undefined) });
          if (gapKey === 'CONFIRMED') controls.push({ key: 'confirm', text: t('المالك أكّد لي العرض دلوقتي', 'The owner just confirmed this listing with me'),
            click: () => void request('saveGap', undefined, gapKey, true) });
        }
        const elements = controls.map((control) => <button type="button" key={control.key} style={button}
          disabled={busy || !!draft || (editingAmount && !active) || (active && control.key === 'save-amount' && !amount)}
          aria-expanded={control.key === opener ? active : undefined} onClick={control.click}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && active && !busy) closeGap(control.key);
          }}>{control.text}</button>);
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
          <div key={gapKey} style={row}>
            {active && media && !gap.canUpload && <span role="status" style={{ flexBasis: '100%' }}>
              {!gap.items.length && t('مفيش ملف مناسب على العرض ده دلوقتي. ', 'No suitable file on this listing yet. ')}
              {t('رفع ملف جديد محتاج حد عنده صلاحية الرفع. بعد ما يرفعه، اقفل الناقص وافتحه تاني.', 'Someone with upload permission must add the file. Then close and reopen this item.')}
            </span>}
            {active && media && (gap.canUpload || gap.items.length > 0) && <span style={{ flexBasis: '100%' }}>{t('اختار ملف من العرض ده. خليه عام بس لو راجعته ومسموح للعميل يشوفه. ده مش بينشر بوست.', 'Choose a file from this listing. Make it public only after review and with permission to show customers. This does not publish a post.')}</span>}
            {elements}
            {active && !gap.items.length && ['AREA', 'PROPERTY'].includes(gapKey) && <span>{t('مفيش اختيارات متاحة دلوقتي.', 'No choices available right now.')}</span>}
          </div>
        );
      })}
      {data?.canManageReplies && <ListingQuestions key={listingId + data.limitedReplies + data.viviaCheckedAt} listingId={listingId} revision={data.limitedReplies} disabled={busy || editingValue} onSaving={onSaving} />}
    </div>
  );
};
