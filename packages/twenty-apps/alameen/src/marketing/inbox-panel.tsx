import { useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import type { InboxReply, InboxRequest } from 'src/marketing/inbox-contract';
import type { ReleaseReceipt } from 'src/marketing/release-contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const border = '1px solid #94a3b888';
const button = {
  background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer',
  border, borderRadius: 6, minHeight: 40, padding: '6px 10px',
} as const;

export const PostInbox = ({ receipt, locked, revision, onChange }: {
  receipt: ReleaseReceipt; locked: boolean; revision: number; onChange: () => void;
}) => {
  const { t, dir } = useOfficeLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [result, setResult] = useState<InboxReply>();
  const { campaignId, version, id, account } = receipt;
  const identity = { campaignId, version };
  const statuses = {
    ANSWERED: t('فيفيا ردّت', 'Vivia replied'),
    UNANSWERED: t('محتاج رد', 'Needs a reply'),
    TRANSFERRED: t('اتحوّلت للمبيعات', 'Transferred to sales'),
    BOOKED: t('المعاينة محجوزة', 'Viewing booked'),
    HELD: t('المعاينة اتعملت', 'Viewing held'),
    NO_SHOW: t('المشتري ماجاش', 'No-show'),
    UNRESOLVED: t('الربط مش مؤكّد', 'Unresolved'),
  };
  const errors = {
    failed: t('مقدرناش نتأكد من النتيجة. حدّث المحادثات.', 'Could not confirm the result. Refresh conversations.'),
    forbidden: t('المحادثات مش متاحة لحسابك.', 'Your account cannot access these conversations.'),
    invalid: t('الطلب مش صالح. حدّث المحادثات.', 'Invalid request. Refresh conversations.'),
    conflict: t('المحادثة اتغيّرت. حدّثها قبل ما تكمّل.', 'Conversation changed. Refresh before continuing.'),
    unresolved: t('مقدرناش نربط التعليق بالمنشور.', 'Could not link the comment to this post.'),
  };
  const send = async (request: InboxRequest) => {
    if (pending.current || locked) return;
    pending.current = true;
    setBusy(true);
    const reply = await callRoute<InboxReply>('/marketing-enquiries', request).catch(() => null);
    // Reading the inbox can retire other approvals, even without a new message.
    if (!reply?.ok || reply.revision !== revision) onChange();
    setResult(reply ?? { ok: false, reason: 'failed' });
    setBusy(false);
    pending.current = false;
  };
  const refresh = () => void send({ ...identity, action: 'list' });
  const simulate = (message: 'price' | 'terms' | 'unlinked') => void send({
    ...identity, action: 'receive', simulated: true, event: 'message_created',
    conversation: { id }, id: message, account, post: message === 'unlinked' ? 'unlinked' : id,
    content: message === 'terms' ? 'ينفع تقسيط على ٥ سنين؟' : 'بكام؟',
  });
  const disabled = locked || busy;
  return <div dir={dir} style={stack} onKeyDown={(event) => {
    if (event.key === 'Escape' && !busy) setOpen(false);
  }}>
    <div style={row}>
      <button type="button" style={button} data-testid="inbox-open" aria-expanded={open}
        disabled={disabled} onClick={() => {
          setOpen(!open);
          if (!open) refresh();
        }}>{open ? t('ارجع للمنشور', 'Back to post') : t('استفسارات المنشور', 'Post enquiries')}</button>
      {result?.ok && <strong role="status" data-testid="inbox-count">
        {t('معاينات اتعملت', 'Held viewings')} · {result.held}
      </strong>}
      {open && <button type="button" style={button} data-testid="inbox-refresh" disabled={disabled}
        onClick={refresh}>{t('حدّث المحادثات', 'Refresh conversations')}</button>}
    </div>
    {open && <>
      <span>{t('محاكاة بس. مفيش رسائل هتتبعت.', 'Simulation only. No messages will be sent.')}</span>
      <span>{t('نسخة المونتاج', 'Cut')} · <bdi>{receipt.cutId}</bdi> · {t('إصدار', 'Revision')} {receipt.mediaRevision}</span>
      {busy && <span role="status">{t('بحدّث المحادثات…', 'Updating conversations…')}</span>}
      {result && !result.ok && <span role="alert">{errors[result.reason]}</span>}
      {result?.ok && <>
        <div style={row}>
          <button type="button" style={button} data-testid="inbox-price" disabled={disabled}
            onClick={() => simulate('price')}>{t('حاكي تعليق عن السعر', 'Simulate a price comment')}</button>
          <button type="button" style={button} data-testid="inbox-terms" disabled={disabled}
            onClick={() => simulate('terms')}>{t('حاكي سؤال عن التقسيط', 'Simulate an installments question')}</button>
          <button type="button" style={button} data-testid="inbox-unlinked" disabled={disabled}
            onClick={() => simulate('unlinked')}>{t('جرّب منشور مش مربوط', 'Try an unlinked post')}</button>
        </div>
        {!result.threads.length && <span>{t('مفيش استفسارات لسه.', 'No enquiries yet.')}</span>}
        {result.threads.map(({ conversationId, buyerId, buyer, listingId, listing, turns, status, mine, claimed }) => {
          const change = (action: 'transfer' | 'claim' | 'book' | 'held' | 'no-show', title: string) =>
            <button type="button" style={button} data-testid={'inbox-' + action} disabled={disabled}
              onClick={() => void send({ ...identity, action, conversationId })}>{title}</button>;
          return <div key={conversationId} style={{ ...stack, borderTop: border, paddingTop: 8 }} data-testid="inbox-thread">
            <div style={row}>
              <strong role="status" data-testid="inbox-status">{statuses[status]}</strong>
              <a data-testid="inbox-buyer" href={'/object/person/' + buyerId} target="_blank" rel="noopener noreferrer">
                {t('المشتري', 'Buyer')} · <bdi>{buyer}</bdi> ↗
              </a>
              <a data-testid="inbox-listing" href={'/object/listing/' + listingId} target="_blank" rel="noopener noreferrer">
                {t('العرض', 'Listing')} · <bdi>{listing}</bdi> ↗
              </a>
            </div>
            {turns.map(({ messageId, words, reply, privateQuestion }) => <div key={messageId} style={stack}>
              <span>{t('المشتري', 'Buyer')} · <bdi>{words}</bdi></span>
              {reply && <span data-testid="inbox-answer">{t('رد فيفيا العلني', 'Vivia’s public reply')} · <bdi>{reply}</bdi></span>}
              {privateQuestion && <span data-testid="inbox-private" style={{ background: '#94a3b822', padding: 8 }}>
                {t('استفسار داخلي خاص', 'Private clarification')} · <bdi>{words}</bdi>
              </span>}
            </div>)}
            <div style={row}>
              {(status === 'ANSWERED' || status === 'UNANSWERED') && change('transfer', t('حوّل للمبيعات', 'Transfer to sales'))}
              {!claimed && status === 'TRANSFERRED' && change('claim', t('استلم المحادثة', 'Take ownership'))}
              {claimed && !mine && status === 'TRANSFERRED' && <span>{t('زميلك استلم المحادثة', 'Taken by a colleague')}</span>}
              {mine && status === 'TRANSFERRED' && change('book', t('احجز معاينة', 'Book viewing'))}
              {mine && status === 'BOOKED' && <>
                {change('held', t('سجّل إن المعاينة اتعملت', 'Mark viewing held'))}
                {change('no-show', t('سجّل إن المشتري ماجاش', 'Mark no-show'))}
              </>}
            </div>
          </div>;
        })}
      </>}
    </>}
  </div>;
};
