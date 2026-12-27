import { useEffect, useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';

import { callRoute } from 'src/front-components/app-route';
import { CollectionRows, matches, Outstanding, type CollectionStatus, type CollectionView } from 'src/front-components/commission-view';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import type { PartnerRequest, PartnerResponse, PartnerRow } from 'src/jobs/partner-balance';
import { asciiDigits } from 'src/jobs/phone';

const border = '1px solid #94a3b877';
const stack = { overflowWrap: 'anywhere', display: 'flex', flexDirection: 'column', minWidth: 0, gap: 8 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const line = { ...row, justifyContent: 'space-between' } as const;
const field = {
  font: 'inherit', color: 'inherit', background: 'transparent', boxSizing: 'border-box', border, borderRadius: 6,
  padding: '6px 10px', minHeight: 40, minWidth: 0, maxWidth: '100%',
} as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;
const primary = { ...button, background: '#126456', borderColor: '#126456', color: '#fff' };
const openRecord = (objectNameSingular: string, objectRecordId: string) =>
  void navigate(AppPath.RecordShowPage, { objectNameSingular, objectRecordId });

const useLabels = () => {
  const { t, locale } = useOfficeLanguage();
  const unknown = t('غير محدد', 'Unknown');
  return {
    t,
    money: (n: number | null) => n === null ? unknown : `${n.toLocaleString(locale)} ${t('ج', 'EGP')}`,
    rate: (n: number | null) => n === null ? unknown : `${n}%`,
    day: (iso: string) => new Date(iso).toLocaleDateString(locale, { timeZone: 'Africa/Cairo' }),
  };
};

const input = (set: (value: string) => void) => (event: unknown) => {
  const value = readSerializedValue(event);
  if (value !== undefined) set(value);
};

type Change = Exclude<PartnerRequest, { action: 'read' }>;
type Actions = { deal: PartnerRow; disabled: boolean; send: (change: Change) => void };

const Override = ({ deal, disabled, send, cancel }: Actions & { cancel: () => void }) => {
  const { t } = useOfficeLanguage();
  const [percent, setPercent] = useState(String(deal.percent ?? ''));
  const [reason, setReason] = useState('');
  const change = input((value) => setPercent(asciiDigits(value).replace('٫', '.')));
  const valid = /^\d+(\.\d)?$/.test(percent) && Number(percent) <= 100 && Number(percent) !== deal.percent && !!reason.trim();
  return (
    <div style={stack}>
      <label style={stack}>
        {t('نسبة الشريك للصفقة دي بس (٠–١٠٠٪)', 'Partner rate for this deal only (0–100%)')}
        <input style={field} disabled={disabled} data-testid="partner-override-percent" dir="ltr" value={percent}
          inputMode="decimal" onInput={change} onChange={change} />
      </label>
      <label style={stack}>
        {t('سبب التعديل', 'Reason for override')}
        <input style={field} disabled={disabled} data-testid="partner-reason" value={reason}
          onInput={input(setReason)} onChange={input(setReason)} maxLength={200} />
      </label>
      <div style={row}>
        <button type="button" style={{ ...primary, opacity: valid && !disabled ? 1 : 0.55 }} disabled={!valid || disabled}
          data-testid="partner-save" onClick={() => send({ action: 'override', dealId: deal.dealId, updatedAt: deal.updatedAt, percent: Number(percent), reason: reason.trim() })}>
          {t('حفظ التعديل', 'Save override')}
        </button>
        <button type="button" style={button} data-testid="partner-cancel" disabled={disabled} onClick={cancel}>{t('إلغاء', 'Cancel')}</button>
      </div>
    </div>
  );
};

const Settlement = ({ deal, disabled, send }: Actions) => {
  const { t, day, money } = useLabels();
  const [text, setText] = useState('');
  const { dealId, updatedAt, candidate } = deal;
  const date = day(deal.agreedAt);
  return (
    <div style={{ ...stack, borderTop: border, paddingTop: 8 }}>
      <strong>{t('صندوق خاص للتجربة فقط · مفيش إرسال', 'Private simulated inbox · Nothing is sent')}</strong>
      {!deal.drafted ? deal.canEdit && (
        <button type="button" style={button} data-testid="partner-draft" disabled={disabled}
          onClick={() => send({ action: 'draft', dealId, updatedAt })}>
          {t('حضّر سؤال خاص لبابا', 'Draft a private question for Dad')}
        </button>
      ) : (
        <>
          <div data-testid="partner-question">
            {t('بابا، دفعنا كام للشريك وإمتى في صفقة', 'Dad, how much did we pay the partner and when for the deal')}
            {' '}<bdi>{deal.name}</bdi> · <bdi>{dealId}</bdi> · <bdi>{date}</bdi>{t('؟', '?')}
          </div>
          <div style={stack} data-testid="partner-replies">
            {deal.replies.map((reply) => (
              <span key={reply.id}>{t('بابا', 'Dad')} · <bdi>{day(reply.at)}</bdi> · <bdi>{reply.text}</bdi></span>
            ))}
          </div>
          {deal.conflict && <strong role="alert" data-testid="partner-conflict">
            {t('الردود متعارضة. راجع الإثبات قبل تسجيل أي دفعة.', 'Conflicting replies. Review the evidence before recording a payout.')}
          </strong>}
          {deal.canEdit && (
            <>
              <label style={stack}>
                <span>{t('رد تجريبي من بابا بالصيغة دي', 'Simulate a reply from Dad in this format')} · <bdi>EGP 10000 {new Date(deal.agreedAt).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' })}</bdi></span>
                <input style={field} data-testid="partner-reply" disabled={disabled} value={text} maxLength={200}
                  onInput={input(setText)} onChange={input(setText)} />
              </label>
              <button type="button" style={button} data-testid="partner-add-reply" disabled={disabled || !text.trim()}
                onClick={() => send({ action: 'reply', dealId, updatedAt, text: text.trim() })}>
                {t('أضف الرد التجريبي', 'Add simulated reply')}
              </button>
              {deal.replies.length > 0 && !deal.conflict && !candidate && (
                <span role="status">{t('مفيش دفعة جديدة مؤكدة. راجع المبلغ وتاريخ الدفع من يوم الصفقة لحد النهارده.', 'No new payout to confirm. Check the amount and use a date from the deal date through today.')}</span>
              )}
              {candidate && !deal.conflict && (
                <button type="button" style={primary} disabled={disabled || !!text.trim()} data-testid="partner-confirm"
                  onClick={() => send({ action: 'confirm', dealId, updatedAt, replyId: candidate.replyId })}>
                  {t('أكّد الإثبات وسجّل الدفع', 'Confirm evidence and record payout')} · <bdi>{money(candidate.amount)}</bdi> · <bdi>{day(candidate.paidAt)}</bdi>
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};

const Detail = ({ deal, disabled, send, editing, edit, back }: Actions & {
  editing: boolean; edit: (active: boolean) => void; back: () => void;
}) => {
  const { t, day, rate, money } = useLabels();
  const agreement = (key: 'prospective' | 'copied' | 'eligible', label: string) => {
    const share = deal[key];
    return (
      <div style={{ ...stack, flex: '1 1 175px' }}>
        <span>{label}</span>
        {share ? (
          <button type="button" style={button} data-testid={`partner-${key}`} onClick={() => openRecord('listingShare', share.id)}>
            <bdi>{rate(share.percent)}</bdi> · <bdi>{day(share.sharedAt)}</bdi>
          </button>
        ) : <span data-testid={`partner-${key}`}>{t('غير موثّق', 'Unverified')}</span>}
      </div>
    );
  };
  const amounts = {
    expected: t('إجمالي العمولة المتوقعة', 'Gross expected commission'),
    received: t('العمولة المحصّلة', 'Commission received'),
    share: t('نصيب الشريك', 'Partner share'),
    paid: t('المدفوع للشريك', 'Paid to partner'),
    owed: t('الباقي للشريك', 'Partner outstanding'),
    internal: t('نصيب السمسار من الباقي', 'Broker share of the remainder'),
  };
  return (
    <div style={stack} data-testid="partner-detail">
      <div style={line}>
        <button type="button" style={button} disabled={disabled} data-testid="partner-back" onClick={back}>{t('كل الشركاء', 'All partners')}</button>
        <button type="button" style={button} data-testid="partner-deal" onClick={() => openRecord('deal', deal.dealId)}>{t('افتح الصفقة', 'Open deal')}</button>
      </div>
      <strong><bdi>{deal.name}</bdi> · <bdi>{day(deal.agreedAt)}</bdi></strong>
      <span><bdi>{deal.listingName}</bdi> · <bdi>{deal.officeName}</bdi></span>
      <div style={row}>
        {agreement('prospective', t('أحدث اتفاق للعرض', 'Latest listing terms'))}
        {agreement('copied', t('الاتفاق المنسوخ للصفقة', 'Copied deal terms'))}
        {!deal.copied && agreement('eligible', t('الاتفاق وقت الصفقة', 'Eligible at deal date'))}
      </div>
      {deal.uncertain && <span role="alert">
        {t('في دفعة عمولة مختلف عليها. راجع التحصيل قبل التسوية.', 'Disputed commission receipt. Review collections before settling.')}
      </span>}
      {deal.issue && <span role="alert">
        {deal.issue === 'ambiguous'
          ? t('في أكتر من اتفاق في نفس الوقت. راجع تاريخ المشاركة.', 'Multiple agreements share the same time. Check the sharing date.')
          : t('راجع المكتب وتاريخ المشاركة والنسبة قبل التسوية.', 'Check the office, sharing date and rate before settling.')}
      </span>}
      {deal.disputedPayout && (
        <div role="alert" data-testid="partner-payout-dispute">
          {deal.candidate
            ? t('الإثبات اتحفظ لكن الدفعة لسه ما اتسجلتش.', 'Evidence saved. The payout has not been recorded yet.')
            : t('الدفعة مش مطابقة للإثبات. راجع المبلغ والتاريخ قبل التسوية.', 'The payment differs from the confirmed payout. Check the amount and date before settling.')}
          {' '}<bdi>{money(deal.disputedPayout.amount)}</bdi> · <bdi>{day(deal.disputedPayout.paidAt)}</bdi>
          {deal.candidate && <button type="button" style={primary} disabled={disabled} data-testid="partner-retry-payout"
            onClick={() => deal.candidate && send({ action: 'confirm', dealId: deal.dealId, updatedAt: deal.updatedAt, replyId: deal.candidate.replyId })}>
            {t('كمّل تسجيل الدفعة', 'Finish recording payout')}
          </button>}
        </div>
      )}
      {deal.pending && <span role="status">{t('مستنيين حفظ الاتفاق. حدّث بعد حساب الصفقة.', 'Waiting for the agreement to be saved. Refresh after the deal recalculates.')}</span>}
      <div style={line}>
        <strong>{t('النسبة المطبقة', 'Applied rate')} · <bdi data-testid="partner-percent">{rate(deal.percent)}</bdi></strong>
        {deal.canEdit && !editing && <button type="button" style={button} disabled={disabled} data-testid="partner-edit" onClick={() => edit(true)}>
          {t('عدّل نسبة الصفقة', 'Override deal rate')}
        </button>}
      </div>
      {editing && <Override deal={deal} disabled={disabled} send={send} cancel={() => edit(false)} />}
      <div style={stack} data-testid="partner-overrides">
        {deal.overrides.map((entry, index) => (
          <span key={index}>
            <bdi>{day(entry.at)}</bdi> · <bdi dir="ltr">{rate(entry.from)} → {rate(entry.to)}</bdi> · <bdi>{entry.reason === 'deal-field' ? t('تعديل مباشر في الصفقة', 'Direct edit on deal') : entry.reason}</bdi>
          </span>
        ))}
      </div>
      {Object.entries(amounts).map(([key, label]) => (
        <div key={key} style={{ ...line, fontWeight: key === 'owed' ? 600 : 400 }}>
          {label}<bdi data-testid={`partner-${key}`}>{money(deal[key as keyof typeof amounts])}</bdi>
        </div>
      ))}
      {deal.payouts.map((payment) => (
        <button key={payment.id} type="button" style={button} data-testid={`partner-payout-${payment.id}`} onClick={() => openRecord('dealPayment', payment.id)}>
          {t('دفعة للشريك', 'Partner payout')} · <bdi>{day(payment.paidAt)}</bdi> · <bdi>{money(payment.amount)}</bdi>
        </button>
      ))}
      {!editing && <Settlement deal={deal} disabled={disabled} send={send} />}
    </div>
  );
};

type Status = 'loading' | 'saving' | 'saved' | 'ready' | 'failed' | NonNullable<PartnerResponse['error']>;

const partnerStatus = (item: PartnerRow): CollectionStatus => {
  if (item.uncertain || item.owed === null || item.pending || item.conflict || item.disputedPayout || item.issue) return 'review';
  if (item.owed > 0) return 'owed';
  return item.paid ? 'paid' : 'notDue';
};

export const PartnerBoard = ({ view, onOpen }: { view: CollectionView; onOpen: (open: boolean) => void }) => {
  const { t, money, rate } = useLabels();
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<Status>('loading');
  const pending = useRef(false);
  const busy = status === 'loading' || status === 'saving';
  const deal = rows.find((item) => item.dealId === selected);
  const send = async (request: PartnerRequest) => {
    if (pending.current) return;
    pending.current = true;
    const reading = request.action === 'read';
    setStatus(reading ? 'loading' : 'saving');
    try {
      const result = await callRoute<PartnerResponse>('/partner-balance', request);
      if (result.rows) {
        setRows(result.rows);
        setRevision((current) => current + 1);
        setEditing(false);
        setStatus(reading ? 'ready' : 'saved');
      } else {
        if (result.error === 'forbidden') setRows([]);
        setStatus(result.error ?? 'failed');
      }
    } catch {
      setStatus('failed');
    } finally {
      pending.current = false;
    }
  };
  const read = () => void send({ action: 'read' });
  useEffect(read, []);
  useEffect(() => onOpen(Boolean(deal)), [deal, onOpen]);
  if (view.kind !== 'all' && view.kind !== 'partner') return null;
  const back = () => {
    setSelected(undefined);
    setEditing(false);
    if (status !== 'failed' && status !== 'conflict') setStatus('ready');
  };
  if (status === 'forbidden') return <div role="status" data-testid="partner-denied">{t('مستحقات الشركاء مش متاحة بصلاحياتك.', 'You do not have access to partner balances.')}</div>;
  const filtered = rows.map((item) => ({ item, status: partnerStatus(item) }))
    .filter(({ item, status }) => matches(view, item.name, status));
  const compact = view.mode === 'list';
  return (
    <section style={{ ...stack, borderTop: border, paddingTop: 12, fontVariantNumeric: 'tabular-nums' }} data-testid="partner-balances"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.repeat || busy || !deal) return;
        if (editing) setEditing(false);
        else back();
      }}>
      <div style={line}>
        <strong>{t('مستحقات الشركاء', 'Partner balances')}</strong>
        <button type="button" style={button} disabled={busy} data-testid="partner-refresh" onClick={read}>{t('تحديث', 'Refresh')}</button>
      </div>
      <div role="status" data-testid="partner-status">
        {status === 'loading' && t('بنراجع المستحقات…', 'Checking balances…')}
        {status === 'saving' && t('بنحفظ…', 'Saving…')}
        {status === 'saved' && t('اتحفظ', 'Saved')}
        {status === 'invalid' && t('راجع النسبة والسبب أو بيانات الرد.', 'Check the rate, reason or reply.')}
        {(status === 'conflict' || status === 'failed') && t('حدّث المستحقات وراجع البيانات قبل ما تكمل.', 'Refresh balances and review the records before continuing.')}
      </div>
      {deal ? <Detail key={revision} deal={deal} disabled={busy || status === 'failed' || status === 'conflict'} send={send}
        editing={editing} edit={setEditing} back={back} /> : status !== 'loading' && status !== 'failed' && (
        <>
          <div style={line}>
            {t('إجمالي الباقي المعروف للشركاء', 'Known partner outstanding')}
            <Outstanding amounts={filtered.map(({ item }) => item.owed)} testId="partner-subtotal" money={money} />
          </div>
          {!filtered.length && <span>{rows.length ? t('مفيش شركاء مطابقين', 'No matching partners') : t('مفيش صفقات مع شركاء', 'No partner deals')}</span>}
          <CollectionRows section="partner" view={view} rows={filtered} columns={['owed', 'paid', 'review', 'notDue']}
            render={(item, status) => (
              <button type="button" key={item.dealId} data-testid={`partner-card-${item.dealId}`}
                style={{ ...button, ...(compact ? line : stack), textAlign: 'start', padding: compact ? 8 : 12 }} onClick={() => setSelected(item.dealId)}>
                <strong><bdi>{item.name}</bdi>{compact && ` · ${status}`}</strong>
                <span><bdi>{item.officeName}</bdi> · {item.issue || item.pending
                  ? t('اتفاق غير موثّق', 'Unverified terms')
                  : item.overrides.length ? t('نسبة معدّلة', 'Deal override')
                  : item.copied ? t('اتفاق منسوخ', 'Copied deal terms') : t('نسبة الصفقة', 'Deal rate')} <bdi>{rate(item.percent)}</bdi></span>
                <span>{t('نصيب الشريك', 'Partner share')} <bdi>{money(item.share)}</bdi> · {t('المدفوع', 'Paid')} <bdi>{money(item.paid)}</bdi></span>
                <strong>{t('الباقي', 'Outstanding')} <bdi>{money(item.owed)}</bdi></strong>
                {item.uncertain && <span>{t('دفعة عمولة مختلف عليها', 'Disputed commission receipt')}</span>}
                {item.owed !== 0 || item.uncertain || item.conflict ? <span>{item.drafted && !item.candidate && !item.conflict && !item.replies.length
                  ? t('مستنيين رد بابا', 'Waiting for Dad')
                  : t('المكتب يراجع التسوية', 'Office to review settlement')}</span> : null}
              </button>
            )} />
        </>
      )}
    </section>
  );
};
