import { useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type CutDraft, draftFor, toEdit } from 'src/marketing/cut-draft';
import { CutForm } from 'src/marketing/cut-form';
import type { ApprovedExport, MediaReply, MediaRequest, MediaState } from 'src/marketing/media-contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const button = {
  color: 'inherit', font: 'inherit', background: 'transparent', border: '1px solid #94a3b888',
  borderRadius: 6, cursor: 'pointer', minHeight: 40, padding: '6px 12px',
};
const primary = { ...button, color: 'white', background: '#126456' };
const video = { width: '100%', maxWidth: 240, maxHeight: 360, borderRadius: 8, background: '#111' };
type Failure = Extract<MediaReply, { ok: false }>['reason'];

export const MediaRevisions = ({ campaignId, onChange }: { campaignId: string; onChange: () => void }) => {
  const { t, dir } = useOfficeLanguage();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<MediaState>();
  const [preview, setPreview] = useState<ApprovedExport>();
  const [draft, renderDraft] = useState<CutDraft>();
  const current = useRef<CutDraft | undefined>(undefined);
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const setDraft = (value?: CutDraft) => {
    current.current = value;
    renderDraft(value);
    setPreview(undefined);
    setFailure(undefined);
  };

  const send = async (request: MediaRequest) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setPreview(undefined);
    setFailure(undefined);
    const reply = await callRoute<MediaReply>('/marketing-media', request).catch(() => null);
    pending.current = false;
    setBusy(false);
    if (!reply?.ok) {
      if (reply?.reason === 'forbidden' || reply?.reason === 'unavailable') {
        setState(undefined);
        setDraft();
      }
      setFailure(reply?.reason ?? 'failed');
    } else if ('preview' in reply) {
      setPreview(reply.preview);
    } else {
      if (request.action !== 'list') onChange();
      setState(reply.state);
      setDraft(reply.state.selected ? undefined : draftFor());
    }
  };

  const refresh = () => void send({ action: 'list', campaignId });
  const close = () => {
    if (pending.current) return;
    setOpen(false);
    setState(undefined);
    setDraft();
  };
  const cut = state?.cuts.find(({ id }) => id === state.selected);
  const exported = state?.media.find(({ id }) => id === cut?.exportId);
  const approved = cut && state?.approved === cut.id;
  const errors = {
    failed: t('العملية ما تمتش. حدّث النسخ وجرّب تاني.', 'Could not confirm the change. Refresh and retry.'),
    forbidden: t('المونتاج مش متاح لحسابك.', 'Your account cannot access edits.'),
    invalid: t('راجع اللقطات والتوقيت وملف التصدير.', 'Check the shots, timings and export file.'),
    unavailable: t('العرض أو الملف مش متاح. راجع مكتبة العقار.', 'Listing or file unavailable. Check the property library.'),
    conflict: t('النسخة اتغيّرت. حدّث النسخ الأول.', 'This cut changed. Refresh before continuing.'),
    setup: t('اطلب من المسؤول ضبط مفتاح اعتماد المونتاج.', 'Ask an administrator to configure the media approval key.'),
  };

  if (!open) return <div style={row}>
    <button type="button" style={button} data-testid={`media-open-${campaignId}`} aria-expanded={false}
      onClick={() => { setOpen(true); refresh(); }}>{t('المونتاج والنسخ', 'Footage and cuts')}</button>
  </div>;

  return <div style={{ ...stack, direction: dir, borderTop: '1px solid #94a3b888', paddingTop: 10 }}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && !pending.current) {
        if (draft && cut) setDraft();
        else close();
      }
    }}>
    <div style={row}>
      <strong>{t('المونتاج والنسخ', 'Footage and cuts')}</strong>
      <button type="button" style={button} disabled={busy} data-testid="media-refresh" onClick={refresh}>{t('تحديث النسخ', 'Refresh cuts')}</button>
      <button type="button" style={button} disabled={busy} onClick={close}>{t('إغلاق', 'Close')}</button>
    </div>
    {failure && <span role="alert" data-testid="media-error">{errors[failure]}</span>}
    {busy && <span role="status">{t('جارٍ تجهيز النسخة…', 'Preparing cut…')}</span>}
    {preview ? <div style={stack}>
      <strong>{t('معاينة التصدير المعتمد فقط', 'Approved export only')}</strong>
      <video key={preview.sha256} data-testid="media-approved" style={video} controls src={preview.url}
        aria-label={t('التصدير المعتمد', 'Approved export')} />
      <button type="button" style={button} onClick={refresh}>{t('ارجع للمونتاج', 'Back to cuts')}</button>
    </div> : state && <>
      {draft ? <>
        <CutForm media={state.media} draft={draft} busy={busy} change={(patch) => {
          if (current.current && !pending.current) setDraft({ ...current.current, ...patch });
        }} />
        <span>{t('حفظ نسخة جديدة بيلغي الاعتماد السابق.', 'Saving a new cut clears previous approval.')}</span>
        <div style={row}>
          <button type="button" style={primary} disabled={busy || !toEdit(draft)} data-testid="media-save" onClick={() => {
            const edit = current.current && toEdit(current.current);
            if (edit) void send({ action: 'save', campaignId, revision: state.revision, edit });
          }}>{t('احفظ نسخة جديدة', 'Save new cut')}</button>
          <button type="button" style={button} disabled={busy} data-testid="media-cancel" onClick={() => cut ? setDraft() : close()}>
            {t('إلغاء', 'Cancel')}
          </button>
        </div>
      </> : cut && <>
        <div style={row}>
          <strong role="status">{approved ? t('تصدير معتمد', 'Approved export') : t('لسه مش معتمدة', 'Not approved')}</strong>
          <button type="button" style={button} disabled={busy} data-testid="media-edit"
            onClick={() => setDraft(draftFor(cut))}>{t('عدّل نسخة', 'Revise cut')}</button>
        </div>
        {exported ? <div style={row}>
          <video style={video} data-testid="media-review" controls preload="metadata" src={exported.url}
            aria-label={t('مراجعة خاصة', 'Private review')} />
          <div style={stack}>
            <bdi>{exported.name}</bdi>
            <span>{t('راجع الصوت والترجمة والغلاف قبل الاعتماد. الاعتماد مش نشر.', 'Check the audio, subtitle and cover. Approval does not publish.')}</span>
            <button type="button" style={primary} disabled={busy} data-testid={approved ? 'media-preview' : 'media-approve'}
              onClick={() => void send(approved
                ? { action: 'preview', campaignId, revision: state.revision, cutId: cut.id }
                : { action: 'approve', sha256: cut.sha256 ?? '', campaignId, revision: state.revision, cutId: cut.id })}>
              {approved ? t('عاين التصدير المعتمد', 'Preview approved export') : t('اعتمد التصدير ده', 'Approve this export')}
            </button>
          </div>
        </div> : <>
          <div style={row}>
            <button type="button" style={primary} disabled={busy} data-testid="media-render"
              onClick={() => void send({ action: 'render', campaignId, revision: state.revision, cutId: cut.id })}>
              {t('صدّر فيديو طولي ٩:١٦', 'Render vertical video (9:16)')}
            </button>
          </div>
          <span>{t('أو ارفع نسخة المونتاج الخارجي كفيديو متعدّل خاص في مكتبة العقار وحدّث النسخ.', 'Or upload your external edit as a private edited video in the property library, then refresh cuts.')}</span>
          {state.media.filter((asset) => asset.stage === 'EDITED' && asset.kind === 'VIDEO').map((asset) =>
            <div key={asset.id} style={row}>
              <bdi>{asset.name}</bdi>
              <button type="button" data-testid={`media-import-${asset.id}`} style={button} disabled={busy}
                onClick={() => void send({ action: 'export', campaignId, revision: state.revision, mediaId: asset.id })}>
                {t('اربط التصدير', 'Link export')}
              </button>
            </div>)}
        </>}
      </>}
      {state.cuts.length > 0 && <div style={stack}>
        <strong>{t('سجل النسخ', 'Cut history')}</strong>
        {state.cuts.map((item, i) => <div key={item.id} style={row}>
          <strong>{i + 1}</strong>
          <bdi>{item.subtitle}</bdi>
          <bdi>{item.start} – {item.end} s</bdi>
          <span>{t('الغلاف', 'Cover')} {item.cover} s</span>
          <span>{t('صور', 'Photos')} {item.photos.length}</span>
          {item.id === cut?.id ? <strong>{t('الحالية', 'Current')}</strong> :
            <button type="button" style={button} data-testid={`media-restore-${i + 1}`} disabled={busy || !!draft}
              onClick={() => void send({ action: 'restore', campaignId, revision: state.revision, cutId: item.id })}>
              {t('استرجع من غير اعتماد', 'Restore without approval')}
            </button>}
        </div>)}
      </div>}
    </>}
  </div>;
};
