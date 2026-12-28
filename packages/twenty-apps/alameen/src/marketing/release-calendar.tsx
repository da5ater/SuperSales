import { useEffect, useRef, useState } from 'react';
import { copyToClipboard } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { PostInbox } from 'src/marketing/inbox-panel';
import { type Channel, type Release, type ReleaseCalendar, type ReleaseReply, type ReleaseRequest, type Slot, validPostLink } from 'src/marketing/release-contract';
import { releaseWeeks } from 'src/marketing/release-week';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const label = { ...stack, flex: '1 1 160px' };
const border = '1px solid #94a3b888';
const control = {
  background: 'transparent', color: 'inherit', font: 'inherit', boxSizing: 'border-box',
  border, borderRadius: 6, minHeight: 40, minWidth: 0, maxWidth: '100%', padding: '6px 10px',
} as const;
const button = { ...control, cursor: 'pointer' };
const primary = { ...button, background: '#126456', color: '#fff' };
const preview = { width: 140, maxWidth: '100%', maxHeight: 235, objectFit: 'contain', borderRadius: 6 } as const;

type Failure = Extract<ReleaseReply, { ok: false }>['reason'];
type Edit = { id?: string; slot: Slot };
export type ReleaseListView = 'calendar' | 'pending';
type Place =
  | { view: 'calendar'; campaignId: string; today: string; onChange: (source?: ReleaseListView) => void }
  | { view: 'today' }
  | { view: 'pending'; campaignId?: string; onChange: (source?: ReleaseListView) => void };

const useLabels = () => {
  const { dir, t } = useOfficeLanguage();
  const channels: Record<Channel, string> = {
    FACEBOOK_PAGE: t('صفحة فيسبوك', 'Facebook Page'),
    INSTAGRAM: t('إنستجرام', 'Instagram'),
    TIKTOK: t('تيك توك (يدوي)', 'TikTok (manual)'),
    FACEBOOK_GROUP: t('جروب فيسبوك', 'Facebook group'),
    WHATSAPP_STATUS: t('حالة واتساب', 'WhatsApp Status'),
    MANUAL: t('وجهة يدوية', 'Manual destination'),
  };
  const statuses: Record<Release['status'], string> = {
    UNVERIFIED: t('لسّه متأكدناش من الملفات. حدّث الجدول للمراجعة. تقدر تلغي الموعد دلوقتي.', 'Media not verified. Refresh to review. You can still cancel from the calendar.'),
    REVIEW: t('محتاج موافقة من اليوم', 'Needs approval in Today'),
    STALE: t('النسخة اتغيّرت. محتاج موافقة جديدة من اليوم.', 'Changed. Needs fresh approval in Today.'),
    STOPPED: t('متوقّف', 'Stopped'),
    MANUAL: t('معتمد · مستني النشر اليدوي', 'Approved · Waiting for manual posting'),
    DISCONNECTED: t('معتمد · الحساب مش متوصل', 'Approved · Account disconnected'),
    SCHEDULED: t('مجدول في المحاكاة', 'Scheduled in simulation'),
    UNCERTAIN: t('النشر التجريبي غير مؤكّد. راجع الإيصال قبل أي محاولة تانية.', 'Test delivery uncertain. Check the receipt before trying again.'),
    FAILED: t('فشل الاختبار · صلاحية الاتصال خلصت', 'Test failed · Connection expired'),
    CANCELLED: t('اتلغى', 'Cancelled'),
    CONFIRMED: t('تم تأكيد النشر اليدوي', 'Manual posting confirmed'),
  };
  const formats = { REEL: t('ريل', 'Reel'), PHOTO: t('صورة', 'Photo') };
  const actions = {
    reconcile: t('راجع الإيصال من غير إعادة النشر', 'Check receipt without reposting'),
    retry: t('حاكي إعادة الاتصال وجرّب تاني', 'Simulate reconnection and retry'),
    simulate: t('قدّم ساعة الاختبار للموعد وحاكي النشر', 'Advance test clock to due time and simulate posting'),
  };
  return { dir, t, channels, formats, statuses, actions };
};

const Preview = ({ format, url, failed }: { format: Slot['format']; url: string; failed?: () => void }) => {
  const { t } = useOfficeLanguage();
  return format === 'REEL'
    ? <video data-testid="release-preview" onError={failed} aria-label={t('معاينة الريل', 'Reel preview')}
        controls preload="metadata" src={url} style={preview} />
    : <img data-testid="release-preview" onError={failed} alt={t('صورة المنشور', 'Post photo')} src={url} style={preview} />;
};

const Editor = ({ calendar, draft, busy, change, save, discard }: {
  calendar: ReleaseCalendar; draft: Edit; busy: boolean;
  change: (patch: Partial<Slot>) => void; save: () => void; discard: () => void;
}) => {
  const { t, channels, formats } = useLabels();
  const { slot } = draft;
  const photo = slot.format === 'PHOTO';
  const url = photo ? calendar.photos.find(({ id }) => id === slot.photoId)?.url : calendar.reel;
  const input = (key: 'account' | 'cairo' | 'copy') => (event: unknown) =>
    change({ [key]: readSerializedValue(event) ?? slot[key] });
  const valid = slot.account.trim() && slot.copy.trim() && slot.cairo && (!photo || url);
  return <div style={stack} onKeyDown={(event) => { if (!busy && event.key === 'Escape') discard(); }}>
    <div style={row}>
      <label style={label}>{t('الوجهة', 'Destination')}
        <select style={control} data-testid="release-channel" disabled={busy} value={slot.channel} onChange={(event) => {
          const channel = (Object.keys(channels) as Channel[]).find((item) => item === readSerializedValue(event));
          if (channel && channel !== slot.channel) change({
            channel, account: '', ...(channel === 'TIKTOK' ? { format: 'REEL', photoId: null } : {}),
          });
        }}>
          {Object.entries(channels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label style={label}>{t('اسم الحساب أو رقمه بالضبط', 'Exact account name or ID')}
        <input style={control} data-testid="release-account" dir="auto" type="text" disabled={busy} maxLength={160}
          value={slot.account} onInput={input('account')} onChange={input('account')} />
      </label>
      <label style={label}>{t('نوع المنشور', 'Format')}
        <select style={control} data-testid="release-format" value={slot.format} disabled={busy || slot.channel === 'TIKTOK'}
          onChange={(event) => change(readSerializedValue(event) === 'PHOTO'
            ? { format: 'PHOTO', photoId: calendar.photos.length === 1 ? calendar.photos[0].id : null }
            : { format: 'REEL', photoId: null })}>
          <option value="REEL">{formats.REEL}</option>
          <option value="PHOTO">{formats.PHOTO}</option>
        </select>
      </label>
      {photo && <label style={label}>{t('الصورة المتعدّلة', 'Edited photo')}
        <select style={control} data-testid="release-photo" value={slot.photoId ?? ''} disabled={busy}
          onChange={(event) => change({ photoId: readSerializedValue(event) || null })}>
          <option value="">{t('اختار صورة', 'Choose photo')}</option>
          {calendar.photos.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      <label style={label}>{t('الموعد بتوقيت القاهرة', 'Date and time in Cairo')}
        <input type="datetime-local" style={{ ...control, direction: 'ltr' }} disabled={busy} data-testid="release-time"
          value={slot.cairo} onInput={input('cairo')} onChange={input('cairo')} />
      </label>
    </div>
    <div style={row}>
      {url && <Preview format={slot.format} url={url} />}
      <label style={label}>{t('نص المنشور', 'Post copy')}
        <textarea dir="auto" maxLength={2200} rows={4} style={control} disabled={busy} data-testid="release-copy"
          value={slot.copy} onInput={input('copy')} onChange={input('copy')} />
      </label>
    </div>
    {!url && <span>{photo
      ? t('اختار صورة متعدّلة من النسخة المعتمدة.', 'Choose an edited photo from the approved cut.')
      : t('تقدر تخطّط دلوقتي. اعتمد التصدير قبل المراجعة.', 'Plan now. Approve the export before review.')}</span>}
    <span>{t('كل تعديل محتاج موافقة جديدة من اليوم.', 'Every edit needs fresh approval in Today.')}</span>
    <div style={row}>
      <button type="button" style={valid ? primary : button} data-testid="release-save" disabled={busy || !valid}
        onClick={save}>{t('احفظ الموعد', 'Save schedule')}</button>
      <button type="button" style={button} data-testid="release-discard" disabled={busy} onClick={discard}>
        {t('تجاهل التعديل', 'Discard changes')}
      </button>
    </div>
  </div>;
};

const ManualPost = ({ url, copy, locked, confirm }: {
  url: string; copy: string; locked: boolean; confirm: (link: string) => void;
}) => {
  const { t } = useOfficeLanguage();
  const [link, renderLink] = useState('');
  const current = useRef('');
  const setLink = (value: string) => {
    current.current = value;
    renderLink(value);
  };
  const [notice, setNotice] = useState('');
  const input = (event: unknown) => setLink(readSerializedValue(event) ?? link);
  const valid = !link.trim() || validPostLink(link.trim());
  const copyText = async () => {
    try {
      await copyToClipboard(copy);
      setNotice('');
    } catch {
      setNotice(t('مقدرناش ننسخ النص. حدده وانسخه بنفسك.', 'Select the post text and copy it manually.'));
    }
  };
  return <div style={stack}>
    <div style={row}>
      {!locked && <a data-testid="release-export" href={url} download target="_blank" rel="noopener noreferrer">
        {t('افتح الملف المعتمد عشان تحفظه ↗', 'Open approved file to save ↗')}
      </a>}
      <button type="button" style={button} data-testid="release-copy-text" disabled={locked}
        onClick={() => void copyText()}>{t('انسخ النص', 'Copy post text')}</button>
      {notice && <span role="status">{notice}</span>}
    </div>
    <label style={stack}>{t('رابط المنشور بعد النشر (اختياري)', 'Post link after publishing (optional)')}
      <input data-testid="release-link" style={{ ...control, direction: 'ltr' }} type="url" placeholder="https://"
        disabled={locked} value={link} onInput={input} onChange={input}
        onKeyDown={(event) => { if (event.key === 'Escape') setLink(''); }} />
    </label>
    {!valid && <span role="alert">{t('اكتب رابط HTTPS من غير بيانات دخول أو سيبه فاضي.', 'Enter an HTTPS link without credentials or leave it blank.')}</span>}
    <button type="button" style={primary} data-testid="release-confirm" disabled={locked || !valid}
      onClick={() => {
        const value = current.current.trim();
        if (!value || validPostLink(value)) confirm(value);
      }}>{t('بأكّد إني نشرت النسخة دي يدويًا على الحساب ده', 'I confirm I posted this version manually to this account')}</button>
  </div>;
};

export const ReleasePanel = (place: Place & { refresh: number }) => {
  const { t, dir, channels, formats, statuses, actions } = useLabels();
  const statusLabel = ({ status, lastStatus }: Release) => lastStatus
    ? t('آخر حالة مسجّلة', 'Last recorded status') + ' · ' + statuses[lastStatus] + ' · ' + statuses[status]
    : statuses[status];
  const [open, setOpen] = useState(place.view === 'pending');
  const [requestedRefresh, setRequestedRefresh] = useState<number>();
  const refreshDue = requestedRefresh !== place.refresh;
  const [calendars, setCalendars] = useState<ReleaseCalendar[]>([]);
  const [failure, setFailure] = useState<Failure>();
  const [broken, setBroken] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [draft, renderDraft] = useState<Edit>();
  const current = useRef<Edit | undefined>(undefined);
  const setDraft = (next?: Edit) => {
    current.current = next;
    renderDraft(next);
    setFailure(undefined);
  };
  const planner = place.view === 'calendar';
  const campaignId = place.view === 'today' ? undefined : place.campaignId;
  const pendingOnly = place.view === 'pending';
  const send = async (request: ReleaseRequest) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    if (request.action === 'list') setRequestedRefresh(place.refresh);
    const reply = await callRoute<ReleaseReply>('/marketing-releases', request).catch(() => null);
    pending.current = false;
    setBusy(false);
    if (reply?.changed && place.view !== 'today') {
      place.onChange(request.action === 'list' ? place.view : undefined);
    }
    if (!reply?.ok) {
      if (reply?.reason === 'forbidden' || reply?.reason === 'unavailable') {
        setCalendars([]);
        setDraft();
      }
      setFailure(reply?.reason ?? 'failed');
      return;
    }
    setDraft();
    if (request.action === 'list') setBroken({});
    if (request.action === 'list' || planner) setCalendars(reply.calendars);
    else setCalendars((previous) => previous.map((calendar) =>
      reply.calendars.find((updated) => updated.campaignId === calendar.campaignId) ?? calendar));
  };
  const refresh = () => void send({ action: 'list', campaignId, pendingOnly });
  useEffect(() => {
    // Keep edits pinned to the revision they started on. Saving checks it on the server.
    if (open && refreshDue && !busy && !current.current) refresh();
  }, [open, refreshDue, busy, draft, place.refresh]);
  const errors = {
    failed: t('مقدرناش نتأكد من آخر حالة. حدّث الجدول.', 'Could not confirm the latest state. Refresh the calendar.'),
    forbidden: t('الجدول مش متاح لحسابك.', 'Your account cannot access the calendar.'),
    invalid: t('راجع الحساب والنص واختار موعد جاي بتوقيت القاهرة.', 'Check the account and copy. Choose a future Cairo time.'),
    unavailable: t('العرض أو النسخة مش متاحين. حدّث الجدول.', 'Listing or cut unavailable. Refresh the calendar.'),
    conflict: t('البيانات اتغيّرت. حدّث الجدول وراجع النسخة الجديدة.', 'Details changed. Refresh and review the new version.'),
    setup: t('مفتاح الاعتماد مش مضبوط.', 'Approval key not configured.'),
  };
  if (!planner && failure === 'forbidden') return null;
  const title = planner ? t('جدول النشر', 'Release calendar') : t('مراجعة مواعيد النشر', 'Review scheduled posts');
  if (!open) return <div style={row}>
    <button type="button" style={button} data-testid={planner ? `release-open-${campaignId}` : 'release-review'}
      aria-expanded={false} onClick={() => setOpen(true)}>{title}</button>
  </div>;
  if (pendingOnly && !failure && !calendars.some((calendar) => calendar.cancellations.length || calendar.entries.length)) return null;
  const stale = !!failure && failure !== 'invalid';
  const discardOnRefresh = !!draft && stale;
  const locked = busy || !!draft || stale || refreshDue;
  const close = () => {
    setOpen(false);
    setRequestedRefresh(undefined);
    setCalendars([]);
    setDraft();
  };
  return <div style={{ ...stack, direction: dir, overflowWrap: 'anywhere', border, padding: 10, borderRadius: 8 }}
    dir={dir} data-testid={planner ? 'release-calendar' : pendingOnly ? 'release-warnings' : 'release-today'}>
    <div style={row}>
      <strong>{pendingOnly ? t('نشر محتاج متابعة', 'Releases needing attention') : title}</strong>
      <button type="button" style={button} data-testid={pendingOnly ? 'release-warnings-refresh' : 'release-refresh'}
        disabled={busy || (!!draft && !discardOnRefresh)} onClick={refresh}>
        {discardOnRefresh ? t('تجاهل التعديل وحدّث الجدول', 'Discard and refresh calendar') : t('حدّث الجدول', 'Refresh calendar')}
      </button>
      {!pendingOnly && <button type="button" style={button} disabled={busy || !!draft} onClick={close}>{t('إغلاق', 'Close')}</button>}
    </div>
    {busy && <span role="status">{t('براجع الجدول…', 'Checking calendar…')}</span>}
    {failure && <span role="alert" data-testid="release-error">{errors[failure]}</span>}
    {!busy && !failure && !calendars.length && <span>{t('مفيش مواعيد للنشر.', 'No scheduled posts.')}</span>}
    {calendars.map((calendar) => {
      const { campaignId, revision, name } = calendar;
      return <div key={campaignId} style={stack}>
        {calendar.cancellations.length > 0 && <div role="status" data-testid="release-pending" style={stack}>
          {calendar.cancellations.map((cancel) => <strong key={cancel.id} data-testid={`release-pending-${cancel.id}`}>
            {t('مستنيين تأكيد الإلغاء من المنصة', 'Waiting for provider cancellation confirmation')} · <bdi>{name}</bdi>
            {' · '}{channels[cancel.channel]} · <bdi>{cancel.account}</bdi> · <bdi>{cancel.cairo.replace('T', ' ')}</bdi> {t('القاهرة', 'Cairo')}
          </strong>)}
        </div>}
        {pendingOnly && calendar.entries.map((entry) => {
          const { id, channel, account, cairo } = entry;
          return <div key={id} role="status" data-testid={`release-warning-${id}`}>
            <strong>{statusLabel(entry)}</strong> · <bdi>{name}</bdi> · {channels[channel]} · <bdi>{account}</bdi>
            {' · '}<bdi>{cairo.replace('T', ' ')}</bdi> {t('القاهرة', 'Cairo')}
          </div>;
        })}
        {!pendingOnly && <>
          <div style={row}>
            <strong><bdi>{name}</bdi></strong>
            {planner && <bdi data-testid="release-terms">{calendar.terms}</bdi>}
            {!calendar.available && <span>{t('العرض مش متاح. المواعيد متوقّفة.', 'Listing unavailable. Schedule stopped.')}</span>}
            {planner && calendar.available && !draft && <button type="button" style={primary} disabled={locked}
              data-testid="release-new" onClick={() => setDraft({ slot: {
                account: '', channel: 'FACEBOOK_PAGE', format: 'REEL', photoId: null, copy: '', cairo: new Date(Date.parse(place.today) + 86_400_000).toISOString().slice(0, 10) + 'T18:00',
              } })}>{t('موعد جديد', 'Add post')}</button>}
          </div>
          {draft && <Editor calendar={calendar} draft={draft} busy={busy || stale}
            change={(patch) => {
              if (current.current && !pending.current) setDraft({ ...current.current, slot: { ...current.current.slot, ...patch } });
            }}
            save={() => {
              if (current.current) void send({ action: 'save', campaignId, revision, ...current.current });
            }}
            discard={() => setDraft()} />}
          {releaseWeeks(calendar.entries).map(([week, entries]) => <div key={week} style={stack}>
            <strong>{t('أسبوع السبت', 'Week of Saturday')} <bdi>{week}</bdi></strong>
            {entries.map((entry) => {
              const { id, channel, account, format, photoId, cairo, copy, version, status, url, receipt } = entry;
              const identity = { campaignId, revision, id, version };
              const missing = !url || broken[id] === url;
              const active = !stale && calendar.available && !['STOPPED', 'CANCELLED', 'CONFIRMED', 'UNCERTAIN'].includes(status);
              const manual = status === 'MANUAL' || status === 'DISCONNECTED';
              const action = status === 'UNCERTAIN' ? 'reconcile'
                : status === 'FAILED' ? 'retry'
                : status === 'SCHEDULED' && entry.simulated ? 'simulate' : null;
              const needsReview = status === 'REVIEW' || status === 'STALE';
              return <div key={id} data-testid={`release-row-${id}`} style={{ ...row, borderTop: border, paddingTop: 8 }}>
                {active && !missing && <Preview key={url} format={format} url={url} failed={() => setBroken((old) => ({ ...old, [id]: url }))} />}
                <div style={label}>
                  <strong><bdi>{cairo.replace('T', ' ')}</bdi> {t('بتوقيت القاهرة', 'Cairo time')}</strong>
                  <span>{channels[channel]} · <bdi>{account}</bdi> · {formats[format]}</span>
                  {!planner && active && <bdi data-testid="release-terms">{calendar.terms}</bdi>}
                  <bdi style={{ whiteSpace: 'pre-wrap' }}>{copy}</bdi>
                  <strong role="status" data-testid="release-status">{receipt?.publisher === 'postiz-test'
                    ? t('تم تأكيد الاختبار فقط · مفيش نشر فعلي', 'Test confirmed · Nothing published')
                    : statusLabel(entry)}</strong>
                  {receipt && <div style={row} data-testid="release-receipt">
                    <span>{t('الإيصال', 'Receipt')} · <bdi>{receipt.id}</bdi></span>
                    {receipt.link && validPostLink(receipt.link) && <a data-testid="release-post-link" href={receipt.link}
                      target="_blank" rel="noopener noreferrer">{receipt.publisher === 'manual'
                        ? t('افتح المنشور', 'Open post') : t('رابط الاختبار', 'Test link')} ↗</a>}
                  </div>}
                  {planner && status === 'CONFIRMED' && channel === 'FACEBOOK_PAGE' && receipt?.publisher === 'postiz-test' &&
                    <PostInbox key={receipt.version} receipt={receipt} locked={locked} onSaved={(previous) => {
                      setCalendars((cards) => cards.map((card) => card.campaignId === campaignId && card.revision === previous
                        ? { ...card, revision: previous + 1 } : card));
                      place.onChange();
                    }} />}
                  {active && manual && !missing && version && <ManualPost key={version} url={url} copy={copy}
                    locked={locked} confirm={(link) => void send({ action: 'confirm', ...identity, link: link || undefined })} />}
                  {active && status !== 'UNVERIFIED' && missing && <span>{t('راجع التصدير والصورة في المونتاج.', 'Check the export or photo in Footage and cuts.')}</span>}
                  <div style={row}>
                    {action && version && (action === 'reconcile' || (active && !missing)) &&
                      <button type="button" style={primary} data-testid={`release-${action}`} disabled={locked}
                        onClick={() => void send({ action, ...identity })}>
                        {actions[action]}
                      </button>}
                    {planner && active && <>
                      <button type="button" style={button} data-testid="release-edit" disabled={locked || status === 'UNVERIFIED'}
                        onClick={() => setDraft({ id, slot: { channel, account, format, photoId, cairo, copy } })}>
                        {t('عدّل أو انقل الموعد', 'Edit or move')}
                      </button>
                      <button type="button" style={button} data-testid="release-cancel" disabled={locked}
                        onClick={() => void send({ action: 'cancel', campaignId, revision, id })}>
                        {t('إلغاء الموعد', 'Cancel post')}
                      </button>
                    </>}
                    {!planner && active && needsReview && !missing && version && <button type="button" style={primary}
                      disabled={locked} data-testid="release-approve"
                      onClick={() => void send({ action: 'approve', ...identity })}>
                      {t('اعتمد النسخة والموعد للحساب ده', 'Approve this version, account and time')}
                    </button>}
                  </div>
                </div>
              </div>;
            })}
          </div>)}
        </>}
      </div>;
    })}
  </div>;
};
