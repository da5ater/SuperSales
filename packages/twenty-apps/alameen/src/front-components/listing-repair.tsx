import { useEffect, useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { PROPERTY_TYPES } from 'src/fields/property-types';
import { knownType, missingTypeFacts, typeFacts } from 'src/fields/type-facts';
import { ListingQuestions } from 'src/front-components/listing-questions';
import { TypeQuestions } from 'src/front-components/type-questions';
import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { type Checklist, type Fact, type GapOption, parseFact, progressText, type RepairResult } from 'src/vivia/checklist';
import { READINESS_ITEMS, type ReadinessItem } from 'src/vivia/readiness';

const row = { display: 'flex', minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', alignItems: 'center', flexWrap: 'wrap', gap: 8 } as const;
const button = { maxWidth: '100%', whiteSpace: 'normal' as const, overflowWrap: 'anywhere' as const, cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const labels = {
  propertyType: ['نوع العقار', 'Property type'], floor: ['الدور', 'Floor'], rooms: ['عدد الأوض', 'Rooms'],
  frontage: ['عرض الواجهة', 'Frontage'], permittedUse: ['النشاط المسموح', 'Permitted use'],
  irrigation: ['طريقة الري', 'Irrigation'], roadAccess: ['الوصول للطريق', 'Road access'],
};
const typeNames = {
  APARTMENT: 'Apartment', HOUSE: 'House', BUILDING_LAND: 'Building land', AGRICULTURAL_LAND: 'Farmland',
  SHOP: 'Shop', BUILDING: 'Building', FACTORY: 'Factory',
};
const inlineGaps = new Set(['PROPERTY_TYPE', 'FLOOR', 'ROOMS', 'FRONTAGE', 'PERMITTED_USE', 'IRRIGATION', 'ROAD_ACCESS']);
const errors = {
  access: 'معندكش صلاحية للمراجعة دي.',
  changed: 'البيانات اتغيرت. راجع العرض تاني قبل الحفظ.',
  paused: 'فيفيا موقوفة. المراجعة مش متاحة دلوقتي.',
  invalid: 'راجع الرقم وحاول تاني.',
  permissionUnchecked: 'مقدرتش أتأكد من الإذن. حمّل العرض تاني.',
  savedRelinked: 'اتحفظ على العقار السابق، بس رابط العرض اتغيّر. راجع العقارين قبل أي تعديل تاني.',
  savedUnchecked: 'اتحفظ التعديل، بس المراجعة فشلت. راجع تاني.',
};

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
  const [data, setData] = useState<Checklist | null>(null);
  const [progressive, setProgressive] = useState(false);
  const english = data?.english === true;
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
      setMessage(edit.field === 'floor' ? 'اكتب رقم دور صحيح من ٠ وطالع.' : edit.field === 'rooms' ? 'اكتب عدد أوض صحيح من ١ وطالع.' :
        english ? 'Enter up to 250 characters.' : 'اكتب لحد ٢٥٠ حرف.');
      return;
    }
    const permission = action === 'enableReplies' || action === 'revokeReplies';
    const writing = permission || action === 'save' || action === 'saveGap' || action === 'prepareMedia';
    pending.current = true;
    if (writing) onSaving?.(true);
    setBusy(true);
    setFailed(false);
    setMessage(permission ? 'بحفظ اختيارك…' : action === 'save' ? 'بحفظ وبراجع…' : 'براجع العرض…');
    try {
      const result = await callRoute<RepairResult>('/listing-repair', {
        listingId, action,
        ...(field && { field, propertyId: data?.propertyId, prior: typeof choice === 'object' ? choice.version ?? gap?.version : gap?.version,
          value: typeof choice === 'object' ? choice.id : choice }),
        ...(permission && { prior: data?.limitedReplies, propertyId: data?.propertyId }),
        ...(edit && { propertyId: data?.property?.id, propertyType: data?.property?.propertyType, field: edit.field, prior: data?.property?.[edit.field], value }),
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
          setMessage('✓ القيمة موجودة على العقار.');
          refresh?.();
        } else {
          const changed = current.propertyType !== original.propertyType || current[draft.field] !== original[draft.field];
          setRecovery(changed ? 'conflict' : null);
          setFailed(true);
          setMessage(changed ? 'القيمة اتغيّرت. الغِ التعديل عشان تشوف القيمة الجديدة.' : 'التعديل لسه مش ظاهر. تقدر تحفظ تاني.');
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
        setMessage('ارفع الملف في خانة الملف. لما ترجع راجع العرض واختار الملف اللي عايز تخليه عام.');
        await navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: result.mediaId });
        return;
      }
      if (action === 'preview') {
        setMessage(result.preview ?? '');
        return;
      }
      if (permission) {
        setMessage(result.checklist.repliesEnabled ? '✓ الردود المحدودة شغّالة.' : '✓ اتلغى الإذن.');
        return;
      }
      const saved = action === 'saveGap' ? '✓ اتحفظ. ' : result.saved ? '✓ اتحفظ على العقار. ' : '';
      setMessage(saved + (action === 'read' ? '' : result.checked ? 'المراجعة تمت.' : 'محتاج مراجعة تانية.'));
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
        setMessage('مقدرتش أتأكد من الحفظ. راجع تاني قبل ما تحفظ.');
      } else {
        setMessage('المراجعة فشلت. حاول تاني.');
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
    <div dir="rtl" data-testid={`listing-repair-${listingId}`} style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 9, padding: 10, border: '1px solid #94a3b8', borderRadius: 8 }}>
      <div style={row}>
        <strong>تقدم فيفيا</strong>
        {data && <bdi dir="ltr">{progressText(data.viviaProgress, missing, data.viviaReady, property?.propertyType)}</bdi>}
        {checkedAt && <span>آخر مراجعة · {checkedAt.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}</span>}
        {stale && <strong>⚠ النتيجة قديمة، راجع تاني</strong>}
        <button type="button" style={button} disabled={busy || (editingValue && recovery !== 'verify')} onClick={() => void request(data && !recovery ? 'check' : 'read')}>راجع تاني</button>
        <span role={failed ? 'alert' : 'status'}>{message}</span>
      </div>
      {editingValue && !busy && !recovery && <span role="status">احفظ التعديل أو الغيه الأول. زر Escape بيلغي التعديل.</span>}
      {data?.canManageReplies && (
        <div style={row}>
          <strong>{data.repliesEnabled ? '✓ الردود المحدودة مفعّلة' : data.limitedReplies?.startsWith('on:') ? 'الإذن متوقف بسبب تغيير العقار' : 'الردود المحدودة مقفولة'}</strong>
          <span>للعرض ده بس، فيفيا ترد على اللي بيسأل بالمعلومات العامة المؤكدة بس. من غير ما تبدأ تواصل أو تغيّر التقدم.</span>
          {data.limitedReplies?.startsWith('on:') ? (
            <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('revokeReplies')}>إلغاء الردود المحدودة</button>
          ) : (
            <button type="button" style={button} disabled={busy || editingValue || !property} onClick={() => void request('enableReplies')}>كمّل بردود محدودة</button>
          )}
          <button type="button" style={button} disabled={busy || editingValue} onClick={() => void request('preview')}>عاين الرد من غير إرسال: {applicable.includes('floor') ? 'المساحة كام والدور كام؟' : 'المساحة كام؟'}</button>
        </div>
      )}
      {property && (
        <div style={{ ...row, direction: english ? 'ltr' : 'rtl' }}>
          <strong>{english ? 'Property details' : 'تفاصيل العقار'}</strong>
          <button type="button" style={button} data-testid="repair-progressive" aria-pressed={progressive}
            disabled={busy || editingValue} onClick={() => setProgressive(!progressive)}>
            {progressive ? (english ? 'Show all details' : 'كل التفاصيل') : (english ? 'One missing detail at a time' : 'الناقص سؤال بسؤال')}
          </button>
          <span role="status">{!identified ? (english ? 'Choose a property type' : 'اختار نوع العقار') : unanswered.length ? (english ? `${unanswered.length} missing` : `ناقص ${unanswered.length}`)
            : (english ? 'Type details complete' : 'تفاصيل النوع كاملة')}</span>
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
          <div key={field} style={{ ...row, direction: english ? 'ltr' : 'rtl' }}>
            <label style={row} data-testid={editing && (text !== String(property[field] ?? '') || recovery || busy) ? 'repair-draft' : undefined}>
              {property[field] == null ? (english ? '○ Missing ' : '○ ناقص ') : '✓ '}{labels[field][english ? 1 : 0]}
              {field === 'propertyType' ? (
                <select data-testid="repair-propertyType" value={text} disabled={disabled || busy || !!recovery}
                  style={{ direction: 'inherit', color: '#1f2937', background: '#fff', padding: 5, font: 'inherit', maxWidth: '100%', minWidth: 0 }}
                  onChange={change} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) cancel('button'); }}>
                  {!identified && <option value="" disabled>{english ? 'Choose a property type' : 'اختار نوع العقار'}</option>}
                  {PROPERTY_TYPES.map(([key, label]) => <option key={key} value={key}>{english ? typeNames[key] : label}</option>)}
                </select>
              ) : <input
                dir={numeric ? 'ltr' : 'auto'} inputMode={numeric ? 'numeric' : 'text'} data-testid={`repair-${field}`} value={text}
                data-escape-value={String(property[field] ?? '')} data-reset-key={String(resetKey)}
                style={{ direction: numeric ? 'ltr' : 'inherit', unicodeBidi: 'plaintext', minWidth: 0, background: '#fff', color: '#1f2937', width: numeric ? 75 : 180, maxWidth: '100%', boxSizing: 'border-box', border: '1px solid #94a3b8', borderRadius: 4, padding: 5, font: 'inherit' }}
                readOnly={busy || !!recovery} disabled={disabled}
                onClick={change}
                onInput={change} onChange={change}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !busy) cancel('escape');
                  if (event.key === 'Enter') save();
                }}
              />}
            </label>
            {!data.editable.includes(field) && <span>{english ? 'Read only' : 'معندكش صلاحية تعديل الخانة دي.'}</span>}
            {field === 'floor' && <span>{english ? '0 = ground floor' : '٠ = أرضي'}</span>}
            {editing && <>
              {field === 'propertyType' && <span>{english ? 'Changing the linked property keeps its answers.' : 'تغيير نوع العقار المرتبط بيحافظ على الإجابات.'}</span>}
              <button type="button" data-testid="repair-save" style={button} disabled={busy || !!recovery} onClick={save}>
                {english ? (text.trim() ? 'Save' : 'Clear value') : (text.trim() ? 'حفظ' : 'مسح القيمة')}
              </button>
              <button type="button" data-testid="repair-cancel" style={button} disabled={busy} onClick={() => cancel('button')}>{english ? 'Cancel' : 'إلغاء'}</button>
            </>}
          </div>
        );
      })}
      {data && READINESS_ITEMS.map(([gapKey, label]) => {
        if (!missing.includes(gapKey) || inlineGaps.has(gapKey)) return null;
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
        const controls = [{
          key: opener,
          text: (active ? 'إقفل' : '○') + ' ' + label + (needsProperty ? ' · اربط العقار الأول' : ''),
          click: () => { if (active) closeGap('toggle'); else void request('options', undefined, needsProperty ? 'PROPERTY' : gapKey); },
        }];
        if (active) {
          if (media && gap.canUpload) controls.push({ key: 'upload', text: gapKey === 'EDITED_VIDEO' ? 'ارفع فيديو متعدل' : 'ضيف صورة للعرض',
            click: () => void request('prepareMedia', undefined, gapKey) });
          for (const item of gap.items) {
            if (media) controls.push({ key: 'review-' + item.id, text: 'راجع ' + (item.name || 'الملف') + (item.usable ? '' : ' · محتاج ملف وبصمة'),
              click: () => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'media', objectRecordId: item.id }) });
            if (!media || item.usable) controls.push({ key: 'save-' + item.id, text: media ? 'خلي الملف عام لفيفيا' : item.name,
              click: () => void request('saveGap', undefined, gapKey, item) });
          }
          if (numeric) controls.push({ key: 'save-amount', text: 'حفظ',
            click: () => void request('saveGap', undefined, gapKey, amount ?? undefined) });
          if (gapKey === 'CONFIRMED') controls.push({ key: 'confirm', text: 'المالك أكّد لي العرض دلوقتي',
            click: () => void request('saveGap', undefined, gapKey, true) });
        }
        const elements = controls.map((control) => <button type="button" key={control.key} style={button}
          disabled={busy || !!draft || (editingAmount && !active) || (active && control.key === 'save-amount' && !amount)}
          aria-expanded={control.key === opener ? active : undefined} onClick={control.click}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && active && !busy) closeGap(control.key);
          }}>{control.text}</button>);
        if (numeric && (active || returned === 'amount')) elements.splice(1, 0, <label key="amount" style={row} data-testid={active && editingAmount ? 'repair-draft' : undefined}>
          {gapKey === 'PRICE' ? 'السعر المطلوب بالجنيه' : 'المساحة بالمتر'}
          <input dir="ltr" inputMode="numeric" style={{ color: '#1f2937', background: '#fff' }} value={active ? gap.text : ''} readOnly={busy || !active}
            disabled={!!draft || (editingAmount && !active)} placeholder={active ? '' : 'اضغط للتعديل'}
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
              {!gap.items.length && 'مفيش ملف مناسب على العرض ده دلوقتي. '}
              رفع ملف جديد محتاج حد عنده صلاحية الرفع. بعد ما يرفعه، اقفل الناقص وافتحه تاني.
            </span>}
            {active && media && (gap.canUpload || gap.items.length > 0) && <span style={{ flexBasis: '100%' }}>اختار ملف من العرض ده. خليه عام بس لو راجعته ومسموح للعميل يشوفه. ده مش بينشر بوست.</span>}
            {elements}
            {active && !gap.items.length && ['AREA', 'PROPERTY'].includes(gapKey) && <span>مفيش اختيارات متاحة دلوقتي.</span>}
          </div>
        );
      })}
      {identified && property?.propertyType && <TypeQuestions key={listingId + property.id + property.propertyType} propertyId={property.id} listingId={listingId} propertyType={property.propertyType} english={english} />}
      {data?.canManageReplies && <ListingQuestions propertyType={property?.propertyType} key={listingId + property?.id + property?.propertyType + data.limitedReplies + data.viviaCheckedAt} listingId={listingId} revision={data.limitedReplies} disabled={busy || editingValue} onSaving={onSaving} />}
    </div>
  );
};
