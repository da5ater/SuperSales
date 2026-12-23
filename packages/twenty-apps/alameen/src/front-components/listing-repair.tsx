import { useEffect, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { type Checklist, type Fact, parseFact, progressText, type RepairResult } from 'src/vivia/checklist';
import { READINESS_ITEMS, type ReadinessItem } from 'src/vivia/readiness';

const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 } as const;
const button = { cursor: 'pointer', padding: '5px 10px', color: '#164e63', background: '#ecfeff', border: '1px solid #67c6d2', borderRadius: 6, font: 'inherit' };
const labels = { floor: 'الدور', rooms: 'عدد الأوض' };
const errors = {
  access: 'معندكش صلاحية للمراجعة دي.',
  changed: 'البيانات اتغيرت. راجع العرض تاني قبل الحفظ.',
  paused: 'فيفيا موقوفة. المراجعة مش متاحة دلوقتي.',
  invalid: 'راجع الرقم وحاول تاني.',
  permissionUnchecked: 'مقدرتش أتأكد من الإذن. حمّل العرض تاني.',
  savedRelinked: 'اتحفظ على العقار السابق، بس رابط العرض اتغيّر. راجع العقارين قبل أي تعديل تاني.',
  savedUnchecked: 'اتحفظ على العقار، بس المراجعة فشلت. راجع تاني.',
};

const destination = (gap: ReadinessItem, propertyId: string | null) => {
  if (gap === 'EDITED_VIDEO') return { target: 'listing', text: 'افتح العرض ← البوست ← ارفع الفيديو المتعدل' };
  if (gap === 'FIVE_PHOTOS' || gap.startsWith('SHOT_')) return { target: 'listing', text: 'افتح العرض ← فيفيا ← الصور' };
  if (propertyId && ['AREA', 'SIZE', 'FINISHING', 'PAPERS'].includes(gap)) return { target: 'property', text: 'افتح العقار' };
  return { target: 'listing', text: propertyId ? 'افتح العرض' : 'اربط العقار من العرض' };
};

type Draft = { field: Fact; text: string };

export const ListingRepair = ({ listingId, refresh, onSaving, onWarning }: {
  listingId: string;
  refresh?: () => void;
  onSaving?: (saving: boolean) => void;
  onWarning?: (message: string) => void;
}) => {
  const [data, setData] = useState<Checklist | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const request = async (action: 'read' | 'check' | 'save' | 'preview' | 'enableReplies' | 'revokeReplies', edit?: Draft) => {
    const value = edit && parseFact(edit.field, edit.text);
    if (edit && value === undefined) {
      setFailed(true);
      setMessage(edit.field === 'floor' ? 'اكتب رقم دور صحيح من ٠ وطالع.' : 'اكتب عدد أوض صحيح من ١ وطالع.');
      return;
    }
    const permission = action === 'enableReplies' || action === 'revokeReplies';
    if (permission || action === 'save') onSaving?.(true);
    setBusy(true);
    setFailed(false);
    setMessage(permission ? 'بحفظ اختيارك…' : action === 'save' ? 'بحفظ وبراجع…' : 'براجع العرض…');
    try {
      const result = await callRoute<RepairResult>('/listing-repair', {
        listingId, action,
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
          setDraft(null);
          setData(null);
        }
        return;
      }
      setDraft(null);
      setData(result.checklist);
      if (action === 'preview') {
        setMessage(result.preview ?? '');
        return;
      }
      if (permission) {
        setMessage(result.checklist.repliesEnabled ? '✓ الردود المحدودة شغّالة.' : '✓ اتلغى الإذن.');
        return;
      }
      const saved = result.saved ? '✓ اتحفظ على العقار. ' : '';
      setMessage(saved + (action === 'read' ? '' : result.checked ? 'المراجعة تمت.' : 'محتاج مراجعة تانية.'));
      if (action !== 'read') refresh?.();
    } catch {
      setFailed(true);
      if (permission) {
        setData(null);
        setMessage(errors.permissionUnchecked);
        return;
      }
      const failure = action === 'save' ? 'مقدرتش أتأكد من الحفظ. راجع تاني.' : 'المراجعة فشلت. حاول تاني.';
      if (action === 'save' && onWarning) {
        onWarning(failure);
        setMessage('');
      } else {
        setMessage(failure);
      }
    } finally {
      if (permission || action === 'save') onSaving?.(false);
      setBusy(false);
    }
  };

  useEffect(() => {
    void request('read');
  }, [listingId]);

  const property = data?.property;
  const missing = data?.viviaMissing ?? [];
  const cancel = () => {
    setDraft(null);
    setMessage('');
    setFailed(false);
  };

  return (
    <div dir="rtl" data-testid={`listing-repair-${listingId}`} style={{ display: 'flex', flexDirection: 'column', gap: 9, padding: 10, border: '1px solid #94a3b8', borderRadius: 8 }}>
      <div style={row}>
        <strong>تقدم فيفيا</strong>
        {data && <bdi dir="ltr">{progressText(data.viviaProgress, missing, data.viviaReady)}</bdi>}
        <button type="button" style={button} disabled={busy || (!!draft && !failed)} onClick={() => void request(data ? 'check' : 'read')}>راجع تاني</button>
        <span role={failed ? 'alert' : 'status'}>{message}</span>
      </div>
      {data?.canManageReplies && (
        <div style={row}>
          <strong>{data.repliesEnabled ? '✓ الردود المحدودة مفعّلة' : data.limitedReplies?.startsWith('on:') ? 'الإذن متوقف بسبب تغيير العقار' : 'الردود المحدودة مقفولة'}</strong>
          <span>للعرض ده بس، فيفيا ترد على اللي بيسأل بالمعلومات العامة المؤكدة بس. من غير ما تبدأ تواصل أو تغيّر التقدم.</span>
          {data.limitedReplies?.startsWith('on:') ? (
            <button type="button" style={button} disabled={busy || !!draft} onClick={() => void request('revokeReplies')}>إلغاء الردود المحدودة</button>
          ) : (
            <button type="button" style={button} disabled={busy || !!draft || !property} onClick={() => void request('enableReplies')}>كمّل بردود محدودة</button>
          )}
          <button type="button" style={button} disabled={busy || !!draft} onClick={() => void request('preview')}>عاين الرد من غير إرسال: المساحة كام والدور كام؟</button>
        </div>
      )}
      {property && data && (['floor', 'rooms'] as const).map((field) => {
        const editing = draft?.field === field;
        const text = editing ? draft.text : String(property[field] ?? '');
        const change = (event: unknown) => {
          const next = readSerializedValue(event);
          if (next !== undefined) setDraft({ field, text: next });
        };
        return (
          <div key={field} style={row}>
            <label style={row}>
              {property[field] == null ? '○ ناقص ' : '✓ '}{labels[field]}
              <input
                dir="ltr" inputMode="numeric" data-testid={`repair-${field}`} value={text}
                style={{ width: 75, border: '1px solid #94a3b8', borderRadius: 4, padding: 5, font: 'inherit' }}
                disabled={busy || !data.editable.includes(field) || (!!draft && !editing)}
                onClick={() => setDraft({ field, text })}
                onInput={change} onChange={change}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') cancel();
                  if (event.key === 'Enter' && editing && !busy) void request('save', draft);
                }}
              />
            </label>
            {field === 'floor' && <span>٠ = أرضي</span>}
            {editing && <>
              <button type="button" style={button} disabled={busy} onClick={() => void request('save', draft)}>{text.trim() ? 'حفظ' : 'مسح القيمة'}</button>
              <button type="button" style={button} disabled={busy} onClick={cancel}>إلغاء</button>
            </>}
          </div>
        );
      })}
      {data && READINESS_ITEMS.map(([gap, label]) => {
        if (!missing.includes(gap) || gap === 'FLOOR' || gap === 'ROOMS') return null;
        const { target, text } = destination(gap, property?.id ?? null);
        return (
          <div style={row} key={gap}>
            <span>○ {label}</span>
            <button type="button" style={button} disabled={busy || !!draft} onClick={() => void navigate(AppPath.RecordShowPage, {
              objectNameSingular: target, objectRecordId: target === 'property' ? property!.id : listingId,
            })}>{text}</button>
          </div>
        );
      })}
    </div>
  );
};
