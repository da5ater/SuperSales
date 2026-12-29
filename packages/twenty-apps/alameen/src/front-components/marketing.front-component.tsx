import { useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, navigate, useRecordId } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { uid } from 'src/ids';
import { ShootBrief } from 'src/marketing/brief/ShootBrief';
import { type ReleaseListView, ReleasePanel } from 'src/marketing/release-calendar';
import { CutResults } from 'src/marketing/results-panel';
import { ShootPanel } from 'src/marketing/shoot-panel';
import { MediaRevisions } from 'src/marketing/media-revisions-panel';
import { type CampaignDraft, editCampaign, newCampaign, visibleCampaigns } from 'src/marketing/board';
import {
  type Campaign, type CampaignBoard, type CampaignReply, type CampaignRequest, STAGE_LABEL, STAGES,
} from 'src/marketing/contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 } as const;
const border = '1px solid #94a3b888';
const panel = { ...stack, border, borderRadius: 10, padding: 12 };
const field = {
  border, borderRadius: 6, font: 'inherit', color: 'inherit', background: 'transparent',
  boxSizing: 'border-box', maxWidth: '100%', minHeight: 40, minWidth: 0, padding: '5px 10px',
} as const;
const button = { ...field, cursor: 'pointer' };
const primary = { ...button, background: '#126456', color: '#fff' };
const photo = { width: 96, height: 78, objectFit: 'cover', borderRadius: 6, background: '#94a3b822' } as const;
const label = { ...stack, flex: '1 1 180px' };

type Failure = Extract<CampaignReply, { ok: false }>['reason'];

const useLabels = () => {
  const { t, en, dir } = useOfficeLanguage();
  return {
    t, dir,
    stage: en ? { PLAN: 'Plan', EDIT: 'Editing', REVIEW: 'Review', SCHEDULED: 'Scheduled', FOLLOW_UP: 'Follow-up' } : STAGE_LABEL,
    next: {
      PLAN: t('صوّر العرض', 'Shoot the listing'),
      EDIT: t('جهّز المونتاج', 'Edit the footage'),
      REVIEW: t('راجع النسخة', 'Review the cut'),
      SCHEDULED: t('اتأكد من الموعد', 'Check the scheduled time'),
      FOLLOW_UP: t('راجع الاستفسارات', 'Review enquiries'),
    },
  };
};

const CampaignCard = ({ board, campaign, locked, editing, onEdit, onCampaignChange, refreshId, dirty, setDirty }: {
  board: CampaignBoard; campaign: Campaign; locked: boolean; editing: boolean; onEdit: () => void;
  onCampaignChange: (source?: ReleaseListView) => void;
  refreshId: number; dirty: boolean; setDirty: (dirty: boolean) => void;
}) => {
  const { t, stage, next } = useLabels();
  const [details, setDetails] = useState(false);
  const { id, dueDate, blocker } = campaign;
  const listing = board.listings.find((item) => item.id === campaign.listingId);
  const owner = board.members.find((member) => member.id === campaign.assigneeId);
  const propertyId = listing?.propertyId;
  const name = listing?.name || campaign.name;

  return (
    <>
      <div style={row}>
        {listing?.thumbnail
          ? <img style={photo} data-testid={`marketing-thumbnail-${id}`} src={listing.thumbnail} alt={t('صورة العرض', 'Listing photo')} />
          : <span style={{ ...photo, display: 'grid', placeItems: 'center' }}>{t('من غير صورة', 'No photo')}</span>}
        <div style={{ ...stack, flex: '1 1 240px' }}>
          <div style={row}>
            <strong style={{ fontSize: 16 }}><bdi>{name}</bdi></strong>
            <span style={{ background: '#94a3b833', borderRadius: 12, padding: '2px 10px' }} data-testid={`marketing-stage-${id}`}>{stage[campaign.stage]}</span>
          </div>
          <div style={row}>
            <span>{t('المسؤول', 'Assigned to')} · <bdi>{owner?.name || t('من غير مسؤول', 'Unassigned')}</bdi></span>
            <span>{t('الموعد', 'Due')} · <bdi>{dueDate || t('من غير موعد', 'No date')}</bdi></span>
            {dueDate === board.today && <strong>{t('النهارده', 'Today')}</strong>}
            {dueDate && dueDate < board.today && <strong>{t('متأخر', 'Overdue')}</strong>}
          </div>
          <div>{t('العائق', 'Blocker')} · <bdi>{blocker || t('مفيش', 'None')}</bdi></div>
          <strong>{t('الخطوة الجاية', 'Next')} · {blocker ? t('حلّ العائق', 'Resolve the blocker') : next[campaign.stage]}</strong>
        </div>
      </div>
      <div style={row}>
        <button type="button" style={button} disabled={locked} data-testid={`marketing-edit-${id}`} onClick={onEdit}>{t('تعديل', 'Edit')}</button>
        {propertyId && <button type="button" style={button} disabled={locked} data-testid={`marketing-property-${id}`}
          onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'property', objectRecordId: propertyId })}>
          {t('افتح العقار', 'Open property')}
        </button>}
        <ShootBrief key={campaign.listingId} campaignId={id} listingId={campaign.listingId} locked={locked && !dirty}
          setDirty={setDirty} onSaved={onCampaignChange} />
        <button type="button" style={button} aria-expanded={details} data-testid={`marketing-details-${id}`}
          onClick={() => setDetails(!details)}>{t('تفاصيل تقنية', 'Technical details')}</button>
      </div>
      {details && <div data-testid={`marketing-technical-${id}`}>
        {t('رقم الحملة', 'Campaign ID')} · <bdi>{id}</bdi> · {t('الإصدار', 'Revision')} {campaign.revision}
      </div>}
      <fieldset disabled={editing} style={{ ...stack, margin: 0, padding: 0, border: 0 }}>
        <MediaRevisions campaignId={id} onChange={onCampaignChange} />
        <ReleasePanel view="calendar" campaignId={id} today={board.today} refresh={refreshId} onChange={onCampaignChange} />
        <CutResults campaignId={id} onChange={onCampaignChange} />
      </fieldset>
    </>
  );
};

type DraftFields = Partial<Pick<Campaign, 'dueDate' | 'assigneeId' | 'stage' | 'listingId' | 'blocker'>>;

const Editor = ({ draft, board, listingId, change, save, cancel, busy, error }: {
  draft: CampaignDraft; board: CampaignBoard; listingId: string | null; change: (patch: DraftFields) => void;
  save: () => void; cancel: () => void; busy: boolean; error: Failure | null;
}) => {
  const { t, stage } = useLabels();
  const stale = error === 'conflict' || error === 'unavailable';
  const retry = error === 'failed';
  const disabled = busy || stale || retry;
  const valid = (draft.action === 'update' || draft.listingId) && draft.dueDate &&
    board.members.some((member) => member.id === draft.assigneeId) && draft.blocker.length <= 500;
  const input = (key: 'assigneeId' | 'dueDate' | 'blocker') => (event: unknown) => {
    change({ [key]: readSerializedValue(event) ?? draft[key] });
  };
  return (
    <div style={stack} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) cancel(); }}>
      <div style={row}>
        {draft.action === 'create' && !listingId && <label style={label}>{t('العرض', 'Listing')}
          <select style={field} disabled={disabled} data-testid="marketing-listing" value={draft.listingId}
            onChange={(event) => change({ listingId: readSerializedValue(event) ?? '' })}>
            <option value="">{t('اختار عرض متاح', 'Choose an active listing')}</option>
            {board.listings.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {draft.action === 'update' && <label style={label}>{t('المرحلة', 'Stage')}
          <select style={field} disabled={disabled} data-testid="marketing-stage" value={draft.stage}
            onChange={(event) => {
              const value = STAGES.find((key) => key === readSerializedValue(event));
              if (value) change({ stage: value });
            }}>
            {STAGES.map((key) => <option key={key} value={key}>{stage[key]}</option>)}
          </select>
        </label>}
        <label style={label}>{t('المسؤول', 'Assigned to')}
          <select style={field} data-testid="marketing-assignee" disabled={disabled} value={draft.assigneeId} onChange={input('assigneeId')}>
            <option value="">{t('اختار المسؤول', 'Choose a person')}</option>
            {board.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </label>
        <label style={label}>{t('الموعد بتوقيت القاهرة', 'Due date in Cairo')}
          <input style={{ ...field, direction: 'ltr' }} type="date" data-testid="marketing-due" disabled={disabled} value={draft.dueDate}
            onInput={input('dueDate')} onChange={input('dueDate')} />
        </label>
      </div>
      <label style={stack}>{t('العائق (اختياري)', 'Blocker (optional)')}
        <input style={field} type="text" data-testid="marketing-blocker" disabled={disabled}
          value={draft.blocker} onInput={input('blocker')} onChange={input('blocker')} />
      </label>
      {draft.blocker.length > 500 && <span role="alert">{t('اكتب العائق في ٥٠٠ حرف بالكتير', 'Keep the blocker to 500 characters')}</span>}
      <div style={row}>
        {!stale && <button type="button" style={valid ? primary : button} data-testid="marketing-save" disabled={busy || !valid} onClick={save}>
          {retry ? t('جرّب تاني', 'Retry') : t('حفظ', 'Save')}
        </button>}
        <button type="button" style={button} data-testid="marketing-cancel" disabled={busy} onClick={cancel}>
          {stale || retry ? t('ارجع لآخر نسخة', 'Reload latest version') : t('إلغاء', 'Cancel')}
        </button>
        {busy && <span role="status">{t('بحفظ…', 'Saving…')}</span>}
      </div>
    </div>
  );
};

export const MarketingBoard = ({ listingId, campaignId }: { listingId: string | null; campaignId?: string }) => {
  const { t, dir } = useOfficeLanguage();
  const [board, setBoard] = useState<CampaignBoard>();
  const [dirtyBrief, setDirtyBrief] = useState<string | null>(null);
  // Child requests can finish with callbacks from before the first brief edit.
  const activeBrief = useRef<string | null>(null);
  const needsRefresh = useRef(true);
  const markBrief = (id: string, dirty: boolean) => {
    if (!dirty && activeBrief.current !== id) return;
    activeBrief.current = dirty ? id : null;
    setDirtyBrief(activeBrief.current);
  };
  const [refreshId, setRefreshId] = useState(0);
  const [warningsId, setWarningsId] = useState(0);
  const invalidateReleases = (source?: ReleaseListView) => {
    // The list that persisted a change already has its latest results.
    if (source !== 'calendar') setRefreshId((n) => n + 1);
    if (source !== 'pending') setWarningsId((n) => n + 1);
  };
  const [week, setWeek] = useState(false);
  const [draft, renderDraft] = useState<CampaignDraft | null>(null);
  // The worker can receive Save before React renders the last input event.
  const activeDraft = useRef<CampaignDraft | null>(null);
  const setDraft = (next: CampaignDraft | null) => {
    activeDraft.current = next;
    renderDraft(next);
  };
  const [error, setError] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  const send = async (request: CampaignRequest) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const reply = await callRoute<CampaignReply>('/marketing-campaigns', request).catch(() => null);
    pending.current = false;
    setBusy(false);
    if (!reply?.ok) {
      setError(reply?.reason ?? 'failed');
      if (reply?.reason === 'forbidden') {
        setDraft(null);
        setBoard(undefined);
      }
      return;
    }
    if (request.action !== 'list') invalidateReleases();
    if (request.action === 'list' && activeBrief.current) {
      needsRefresh.current = true;
      return;
    }
    setError(null);
    setDraft(null);
    setBoard(reply.board);
  };

  const refreshBoard = (mode?: 'discardDraft') => {
    if (activeBrief.current || (activeDraft.current && mode !== 'discardDraft') || pending.current) {
      needsRefresh.current = true;
      return;
    }
    needsRefresh.current = false;
    void send({ action: 'list' });
  };
  const refresh = (source?: ReleaseListView) => {
    invalidateReleases(source);
    refreshBoard();
  };
  useEffect(() => {
    if (needsRefresh.current && !dirtyBrief && !draft && !busy) refreshBoard();
  }, [dirtyBrief, draft, busy]);

  const messages = {
    forbidden: t('التسويق مش متاح ليك', 'You do not have access to marketing'),
    unavailable: t('العرض أو المسؤول مبقاش متاح. ارجع لآخر نسخة.', 'The listing or assignee is no longer available. Reload the latest version.'),
    invalid: t('راجع بيانات الحملة قبل الحفظ', 'Check the campaign details before saving'),
    conflict: t('حد عدّل الحملة. ارجع لآخر نسخة قبل التعديل.', 'Someone changed this campaign. Reload before editing.'),
    failed: draft
      ? t('مقدرناش نتأكد من الحفظ. جرّب تاني بنفس البيانات.', 'Save not confirmed. Retry with the same details.')
      : t('مقدرناش نحمّل الحملات. جرّب تحديث.', 'Could not load campaigns. Try refreshing.'),
  };
  if (error === 'forbidden') return <div style={{ direction: dir }} data-testid="marketing-forbidden">{messages.forbidden}</div>;
  const failure = error && <div role="alert" data-testid="marketing-error">{messages[error]}</div>;
  const locked = busy || !!draft || !!dirtyBrief;
  const open = (next: CampaignDraft) => {
    if (activeBrief.current || activeDraft.current || pending.current) return;
    setError(null);
    setDraft(next);
  };
  const reload = <button type="button" style={button} disabled={locked} data-testid="marketing-refresh" onClick={() => refresh()}>{t('تحديث', 'Refresh')}</button>;
  if (!board) return <div style={{ ...panel, direction: dir }}>
    {error ? <>{failure}{reload}</> : <span role="status">{t('بحمّل الحملات…', 'Loading campaigns…')}</span>}
  </div>;

  const campaigns = visibleCampaigns(board, listingId, week, campaignId);
  const selected = t(' (محدد)', ' (selected)');
  const canCreate = !campaignId && (listingId ? board.listings.some((item) => item.id === listingId) : !!board.listings.length);
  const empty = campaignId ? t('الحملة مش متاحة للتسويق', 'Campaign unavailable')
    : !canCreate ? t('مفيش عرض متاح للتسويق', 'No active listing available for marketing')
    : week ? t('مفيش حملات الأسبوع ده', 'No campaigns this week') : t('مفيش حملات لسه', 'No campaigns yet');
  const editor = draft && <>
    {failure}
    <Editor board={board} draft={draft} listingId={listingId} busy={busy} error={error}
      change={(patch) => {
        if (activeDraft.current && !pending.current) setDraft({ ...activeDraft.current, ...patch });
      }}
      save={() => { if (activeDraft.current) void send(activeDraft.current); }}
      cancel={() => {
        if (pending.current) return;
        if (error && error !== 'invalid') {
          invalidateReleases();
          refreshBoard('discardDraft');
        } else {
          setDraft(null);
          setError(null);
        }
      }} />
  </>;

  return (
    <div style={{ ...stack, direction: dir, padding: 12, gap: 14, overflowWrap: 'anywhere' }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        {!campaignId && <div role="group" aria-label={t('موعد الحملة', 'Campaign due date')} style={row}>
          <button type="button" style={!week ? primary : button} disabled={locked} data-testid="marketing-all"
            onClick={() => setWeek(false)}>{t('الكل', 'All')}{!week && selected}</button>
          <button type="button" style={week ? primary : button} disabled={locked} data-testid="marketing-week"
            onClick={() => setWeek(true)}>{t('الأسبوع ده', 'This week')}{week && selected}</button>
        </div>}
        <div style={row}>
          {reload}
          {canCreate && <button type="button" style={primary} disabled={locked} data-testid="marketing-new"
            onClick={() => open(newCampaign(board.today, listingId))}>{t('حملة جديدة', 'New campaign')}</button>}
        </div>
      </div>
      <span>
        {!campaignId && t('الأسبوع من السبت للجمعة بتوقيت القاهرة. ', 'Saturday to Friday in Cairo. ')}
        {t('تغيير المرحلة مش موافقة ومش بينشر حاجة.', 'Changing stage never approves or publishes anything.')}
      </span>
      {!listingId && !campaignId && <ShootPanel board={board} refresh={refresh} />}
      {!listingId && <ReleasePanel view="pending" campaignId={campaignId} refresh={warningsId} onChange={refresh} />}
      {!draft && failure}
      {draft?.action === 'create' && <div style={panel}>{editor}</div>}
      <div style={stack} data-testid={week ? 'marketing-week-cards' : 'marketing-cards'}>
        {!campaigns.length && <span>{empty}</span>}
        {!campaigns.length && campaignId && <CutResults campaignId={campaignId} onChange={refresh} />}
        {campaigns.map((campaign) => (
          <div key={campaign.id} style={panel} data-testid={`marketing-card-${campaign.id}`}>
            <CampaignCard refreshId={refreshId} board={board} campaign={campaign} locked={locked} dirty={dirtyBrief === campaign.id}
              editing={draft?.action === 'update' && draft.id === campaign.id}
              setDirty={(dirty) => markBrief(campaign.id, dirty)}
              onEdit={() => open(editCampaign(campaign))}
              onCampaignChange={refresh} />
            {draft?.action === 'update' && draft.id === campaign.id && editor}
          </div>
        ))}
      </div>
    </div>
  );
};

const Marketing = () => {
  const listingId = useRecordId();
  return <MarketingBoard key={listingId} listingId={listingId} />;
};

export default defineFrontComponent({
  universalIdentifier: uid('frontComponent.marketing'),
  name: 'marketing-front-component',
  description: 'التسويق',
  component: Marketing,
});
