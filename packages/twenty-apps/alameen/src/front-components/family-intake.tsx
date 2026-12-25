import { useEffect, useRef, useState } from 'react';

import type { FamilyItem, FamilyRequest, FamilyResult } from 'src/family-intake/contract';
import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';

const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const button = { font: 'inherit', color: '#1f2937', background: '#fff', padding: '6px 10px', border: '1px solid #d4d4d8', borderRadius: 6, cursor: 'pointer', minHeight: 36 };
const primary = { ...button, color: '#fff', background: '#2563eb', border: '1px solid #2563eb' };
const muted = { color: '#4b5563', fontSize: 12 };
const english = {
  'السعر بالجنيه': 'Price (EGP)',
  'المساحة': 'Area (m²)',
  'الدور': 'Floor',
  'محتاج قرار': 'Pending',
  'مؤجل': 'Deferred',
  'مقبول': 'Accepted',
  'مرفوض': 'Rejected',
  'حدد الشقة': 'Choose a flat',
  'تعارض في الدور': 'Floor conflict',
  'مؤكد': 'Confirmed',
  'للمراجعة': 'Review',
  'العرض اتغير. حدّث وراجع تاني': 'Offer changed. Reload before reviewing.',
  'راجع الأرقام والشقة': 'Check the values and flat.',
  'تعذر إتمام الطلب': 'Request failed.',
  'تعذر التحقق من العرض': 'Could not verify the offer.',
  'عرض خاص': 'Private offer',
  'حدد الشقة قبل ربط الصور': 'Choose a flat before attaching photos',
  'إلى': 'To',
  'مصرّح به': 'Authorized',
  'اسمح بالسؤال': 'Authorize',
  'الحالي': 'Current',
  'المقترح': 'Proposed',
  'اربط الملفات الجديدة': 'Attach new files',
  'تأكيد العرض': 'Confirm offer',
  'دور الوسيط': 'Broker floor',
  'قبول': 'Accept',
  'رفض': 'Reject',
  'تأجيل': 'Defer',
  'أكد العرض قبل قبول دور الوسيط': 'Confirm the offer before accepting',
  'تحديث': 'Reload',
  'براجع العرض…': 'Checking offer…',
  'تسجيل': 'Voice note',
  'صورة الشقة': 'Photo',
  'مفيش قرارات دلوقتي': 'No decisions right now',
};
type Label = keyof typeof english;
const useFamilyLanguage = () => {
  const { t, dir, locale } = useOfficeLanguage();
  return { dir, locale, t: (label: Label) => t(label, english[label]) };
};

const fields = [
  ['price', 'السعر بالجنيه'],
  ['sizeM2', 'المساحة'],
  ['floor', 'الدور'],
] as const;
const conflictLabels = {
  pending: 'محتاج قرار',
  deferred: 'مؤجل',
  accepted: 'مقبول',
  rejected: 'مرفوض',
} as const;

const parseDigits = (raw: string) => {
  const digits = raw.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  return /^\d+$/.test(digits) ? Number(digits) : NaN;
};

const Offer = ({ item, busy, request }: {
  item: FamilyItem;
  busy: boolean;
  request: (body: FamilyRequest) => void;
}) => {
  const { locale, t } = useFamilyLanguage();
  const { id, version, candidates, proposed, evidence, question, conflict, confirmed, attachmentsOnly } = item;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const candidate = candidates.length === 1 ? candidates[0] : candidates.find((option) => option.listingId === selected);
  const [draft, setDraft] = useState({
    price: String(proposed.price ?? ''),
    sizeM2: String(proposed.sizeM2 ?? ''),
    floor: String(proposed.floor ?? ''),
  });
  const facts = { price: parseDigits(draft.price), sizeM2: parseDigits(draft.sizeM2), floor: parseDigits(draft.floor) };
  const incomplete = busy || !Object.values(facts).every(Number.isSafeInteger);
  const photos = evidence.filter((source) => source.kind === 'photo');
  const pending = conflict && (conflict.status === 'pending' || conflict.status === 'deferred');

  return (
    <div data-testid={`family-offer-${id}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0, padding: 10, borderRadius: 8, border: '1px solid #e5e5e5', background: '#fff', color: '#1f2937', fontSize: 13, overflowWrap: 'anywhere' }}>
      <button type="button" data-testid="family-open" aria-expanded={open} onClick={() => setOpen(!open)}
        style={{ ...button, ...row, textAlign: 'start', border: 0, padding: 0 }}>
        <span style={{ ...muted, background: '#eef2ff', color: '#3730a3', padding: '3px 8px', borderRadius: 10 }}>{t('عرض خاص')}</span>
        <strong style={{ flex: '1 1 140px' }}><bdi>{candidate?.name ?? t('حدد الشقة')}</bdi></strong>
        {pending ? t('تعارض في الدور') : confirmed ? t('مؤكد') : t('للمراجعة')}
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && <>
        {candidates.length > 1 && <div style={row}>
          {t('حدد الشقة قبل ربط الصور')}
          {candidates.map(({ listingId, name }) => (
            <button key={listingId} data-testid={`family-candidate-${listingId}`} type="button" disabled={busy}
              aria-pressed={listingId === selected} style={listingId === selected ? primary : button} onClick={() => setSelected(listingId)}>
              <bdi>{name}</bdi>
            </button>
          ))}
        </div>}
        {evidence.filter((source) => source.kind !== 'photo').map((source) => (
          <div key={source.messageId} style={{ display: 'grid', gap: 4, minWidth: 0 }}>
            <span style={muted}><bdi>{source.sender}</bdi> · <bdi>{new Date(source.at).toLocaleString(locale, { timeZone: 'Africa/Cairo' })}</bdi></span>
            {source.kind === 'voice' && source.url && <audio controls preload="metadata" src={source.url} aria-label={`${t('تسجيل')} · ${source.sender}`} style={{ width: '100%', maxWidth: 360 }} />}
            <bdi>{source.text}</bdi>
          </div>
        ))}
        {photos.length > 0 && <div style={row}>
          {photos.map(({ sender, at, messageId, url, text }, index) => (
            <div key={messageId} style={{ ...muted, width: 100 }}>
              {url && <img src={url} alt={`${t('صورة الشقة')} ${index + 1} · ${sender}`} style={{ width: '100%', height: 76, objectFit: 'cover', borderRadius: 6 }} />}
              {text && <div><bdi>{text}</bdi></div>}
              <bdi>{sender}</bdi> · <bdi>{new Date(at).toLocaleString(locale, { timeZone: 'Africa/Cairo' })}</bdi>
            </div>
          ))}
        </div>}
        {question && <div style={{ ...row, background: '#f5f6f8', borderRadius: 6, padding: 8 }}>
          <div style={{ flex: '1 1 180px' }}>
            <div style={muted}>{t('إلى')} <bdi>{question.recipient}</bdi> · <bdi>{candidates.map(({ name }) => name).join(' / ')}</bdi></div>
            <bdi>{question.text}</bdi>
          </div>
          {question.authorized ? <span>{t('مصرّح به')}</span> :
            <button type="button" data-testid="family-authorize" style={button} disabled={busy}
              onClick={() => request({ action: 'authorize', id, version })}>{t('اسمح بالسؤال')}</button>}
        </div>}
        {candidate && <>
          <div style={{ ...row, alignItems: 'start' }}>
            {fields.map(([field, label]) => (
              <label key={field} style={{ display: 'grid', gap: 4, flex: '1 1 130px', minWidth: 0 }}>
                <strong>{t(label)}</strong>
                <span style={muted}>{t('الحالي')} <bdi>{candidate.current[field]?.toLocaleString(locale) ?? '—'}</bdi></span>
                <span style={muted}>{t('المقترح')} <bdi>{proposed[field]?.toLocaleString(locale) ?? '—'}</bdi></span>
                {!confirmed && !attachmentsOnly && <input data-testid={field === 'sizeM2' ? 'family-area' : `family-${field}`} value={draft[field]}
                  style={{ ...button, cursor: 'text', direction: 'ltr', minWidth: 0 }} dir="ltr" inputMode="numeric" readOnly={busy}
                  data-escape-value={String(proposed[field] ?? '')} data-reset-key={version}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setDraft((current) => ({ ...current, [field]: String(proposed[field] ?? '') }));
                  }}
                  onInput={(event) => {
                    const value = readSerializedValue(event) ?? '';
                    setDraft((current) => ({ ...current, [field]: value }));
                  }} />}
              </label>
            ))}
          </div>
          {!confirmed && <div style={row}>
            <button type="button" data-testid="family-confirm" disabled={incomplete} style={incomplete ? { ...button, background: '#f4f4f5', color: '#52525b', cursor: 'not-allowed' } : primary}
              onClick={() => request({ action: 'confirm', id, version, listingId: candidate.listingId, facts })}>{t(attachmentsOnly ? 'اربط الملفات الجديدة' : 'تأكيد العرض')}</button>
          </div>}
        </>}
        {conflict && <div style={{ ...row, borderTop: '1px solid #e5e5e5', paddingTop: 8 }}>
          <strong>{t('دور الوسيط')} <bdi>{conflict.floor.toLocaleString(locale)}</bdi></strong>
          <span style={muted}>{t(conflictLabels[conflict.status])}</span>
          {pending && <>
            <button type="button" data-testid="family-accept" style={button} disabled={busy || !confirmed}
              onClick={() => request({ action: 'accept', id, version })}>{t('قبول')}</button>
            <button type="button" data-testid="family-reject" style={button} disabled={busy}
              onClick={() => request({ action: 'reject', id, version })}>{t('رفض')}</button>
            {conflict.status === 'pending' && <button type="button" data-testid="family-defer" style={button} disabled={busy}
              onClick={() => request({ action: 'defer', id, version })}>{t('تأجيل')}</button>}
            {!confirmed && <span style={muted}>{t('أكد العرض قبل قبول دور الوسيط')}</span>}
          </>}
        </div>}
      </>}
    </div>
  );
};

export const FamilyIntake = ({ refresh = 0, empty = false }: { refresh?: number; empty?: boolean }) => {
  const [data, setData] = useState<Extract<FamilyResult, { ok: true }> | null>(null);
  const { dir, t } = useFamilyLanguage();
  const [error, setError] = useState<Label | null>(null);
  const [busy, setBusy] = useState(true);
  const pending = useRef(false);

  const request = async (body: FamilyRequest) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await callRoute<FamilyResult>('/family-intake', body);
      if (result.ok) setData(result);
      else if (result.reason === 'access') setData(null);
      else if (result.reason === 'changed') setError('العرض اتغير. حدّث وراجع تاني');
      else if (result.reason === 'invalid') setError('راجع الأرقام والشقة');
      else setError('تعذر إتمام الطلب');
    } catch {
      setError('تعذر التحقق من العرض');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  useEffect(() => { void request({ action: 'read' }); }, [refresh]);

  if (!busy && !data?.items.length && !error) return empty ? <span style={{ ...muted, direction: dir }}>{t('مفيش قرارات دلوقتي')}</span> : null;
  return <div style={{ direction: dir, display: 'grid', gap: 8, minWidth: 0 }}>
    {error && <div role="alert" style={{ ...row, color: '#b91c1c' }}>
      {t(error)}
      <button type="button" style={button} onClick={() => void request({ action: 'read' })}>{t('تحديث')}</button>
    </div>}
    {busy && <span role="status" style={muted}>{t('براجع العرض…')}</span>}
    {data?.items.map((item) => <Offer key={JSON.stringify([item.id, item.proposed])} item={item} busy={busy} request={request} />)}
  </div>;
};
