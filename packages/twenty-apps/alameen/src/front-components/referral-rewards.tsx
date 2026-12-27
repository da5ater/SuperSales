import { useEffect, useRef, useState } from 'react';

import { callRoute } from 'src/front-components/app-route';
import { collectionLayout, matches, type CollectionView } from 'src/front-components/commission-view';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { asciiDigits } from 'src/jobs/phone';
import {
  MAX_REFERRAL_QUERY, MAX_REFERRAL_TERMS, type ReferralDeal, type ReferralPerson, type ReferralRequest, type ReferralResponse,
} from 'src/jobs/referral';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const;
const heading = { ...row, justifyContent: 'space-between' } as const;
const border = '1px solid #94a3b877';
const field = {
  font: 'inherit', color: 'inherit', background: 'transparent', boxSizing: 'border-box',
  border, borderRadius: 6, padding: '6px 10px', minHeight: 40, minWidth: 0, maxWidth: '100%',
} as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;
const primary = { ...button, color: '#fff', background: '#126456', borderColor: '#126456' };
const definition = { margin: 0, fontWeight: 600 } as const;
const link = { display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 40, maxWidth: '100%' } as const;

const useRewardLabels = () => {
  const { t, locale, dir } = useOfficeLanguage();
  return {
    t, dir,
    money: (amount: number) => `${amount.toLocaleString(locale)} ${t('ج', 'EGP')}`,
    date: (iso: string) => new Date(iso).toLocaleDateString(locale, { timeZone: 'Africa/Cairo' }),
  };
};

type SearchResult = { query: string; people: ReferralPerson[] };
type Edit = { action: 'approve' | 'settle'; dealId: string };
type Send = (request: ReferralRequest) => Promise<void>;

const RecordLink = ({ kind, record, testId }: {
  kind: 'person' | 'deal'; record: ReferralPerson; testId: string;
}) => {
  const { t } = useOfficeLanguage();
  return (
    <a href={`/object/${kind}/${record.id}`} target="_blank" rel="noopener noreferrer" style={link} data-testid={testId}>
      <bdi>{record.name || t('بدون اسم', 'Unnamed record')}</bdi> <span aria-hidden="true">↗</span>
    </a>
  );
};

const AgreementEditor = ({ deal, locked, result, send, cancel }: {
  deal: ReferralDeal; locked: boolean; result?: SearchResult; send: Send; cancel: () => void;
}) => {
  const { t, dir } = useOfficeLanguage();
  const [recipient, setRecipient] = useState(deal.recipient);
  const [query, setQuery] = useState('');
  const [terms, setTerms] = useState(deal.terms ?? '');
  const [amount, setAmount] = useState(String(deal.amount ?? ''));
  const searchQuery = query.trim();
  const people = result?.query === searchQuery ? result.people : undefined;
  const queryTooLong = searchQuery.length > MAX_REFERRAL_QUERY;
  const search = () => void send({ action: 'search', query: searchQuery });
  const agreedTerms = terms.trim();
  const termsTooLong = agreedTerms.length > MAX_REFERRAL_TERMS;
  const amountInPounds = Number(amount);
  const validAmount = /^\d+$/.test(amount) && amountInPounds > 0 && Number.isSafeInteger(amountInPounds * 1_000_000);
  const valid = recipient && validAmount && agreedTerms.length > 0 && !termsTooLong;
  const changeSearch = (event: unknown) => setQuery(readSerializedValue(event) ?? '');
  const changeTerms = (event: unknown) => setTerms(readSerializedValue(event) ?? '');
  const changeAmount = (event: unknown) => setAmount(asciiDigits(readSerializedValue(event) ?? ''));

  return (
    <div className="restore-disclosure-focus" style={{ ...stack, border, borderRadius: 6, padding: 12, flexBasis: '100%' }} data-testid="referral-editor">
      <div style={{ ...row, alignItems: 'end' }}>
        <label style={{ ...stack, flex: '1 1 180px' }}>
          {t('دوّر على مستلم المكافأة', 'Find the reward recipient')}
          <input style={{ ...field, direction: dir }} value={query} disabled={locked} data-testid="referral-person-search"
            onInput={changeSearch} onChange={changeSearch} onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.repeat && !locked && !queryTooLong) search();
            }} />
        </label>
        <button type="button" style={button} disabled={locked || queryTooLong} data-testid="referral-search" onClick={search}>{t('بحث', 'Search')}</button>
      </div>
      {queryTooLong && <span role="status">{t(`اكتب ${MAX_REFERRAL_QUERY} حرف أو أقل في البحث.`, `Search with ${MAX_REFERRAL_QUERY} characters or fewer.`)}</span>}
      {people?.length === 0 && <span role="status">{t('مفيش أشخاص مطابقين للبحث.', 'No people found.')}</span>}
      {people && people.length > 0 && (
        <div role="group" aria-label={t('نتائج البحث عن مستلم المكافأة', 'Reward recipient search results')} style={row}>
          {people.map((person) => (
            <button key={person.id} type="button" style={recipient?.id === person.id ? primary : button} disabled={locked}
              data-testid={`referral-person-${person.id}`} onClick={() => setRecipient(person)}>
              <bdi>{person.name || t('بدون اسم', 'Unnamed person')}</bdi>
            </button>
          ))}
        </div>
      )}
      <div role="status">
        {t('المستلم المختار', 'Selected recipient')} <strong><bdi>{recipient?.name || (recipient ? t('بدون اسم', 'Unnamed person') : t('لسه ما اتحددش', 'None selected'))}</bdi></strong>
      </div>
      <label style={stack}>
        {t('شروط المكافأة المتفق عليها', 'Agreed reward terms')}
        <textarea style={{ ...field, width: '100%', resize: 'vertical', unicodeBidi: 'plaintext' }} value={terms} rows={3}
          disabled={locked} data-testid="referral-terms" onInput={changeTerms} onChange={changeTerms} />
      </label>
      {termsTooLong && <div role="status">{t(`اكتب ${MAX_REFERRAL_TERMS} حرف أو أقل في الشروط.`, `Use ${MAX_REFERRAL_TERMS} characters or fewer for the terms.`)}</div>}
      <label style={{ ...stack, maxWidth: 240 }}>
        {t('المبلغ المتفق عليه بالجنيه', 'Agreed amount in EGP')}
        <input style={{ ...field, direction: 'ltr' }} inputMode="numeric" value={amount} disabled={locked} data-testid="referral-amount"
          onInput={changeAmount} onChange={changeAmount} />
      </label>
      {amount !== '' && !validAmount && <div role="status">{t('اكتب مبلغ أكبر من صفر بالجنيه من غير كسور.', 'Enter a positive amount in whole EGP.')}</div>}
      <div style={row}>
        <button type="button" style={{ ...primary, opacity: locked || !valid ? 0.55 : 1 }} disabled={locked || !valid}
          data-testid="referral-save" onClick={() => {
            if (valid) void send({ action: 'approve', dealId: deal.id, version: deal.version, recipientId: recipient.id, terms: agreedTerms, amount: amountInPounds });
          }}>{deal.status === 'OWED' ? t('احفظ التصحيح', 'Save agreed correction') : t('اعتمد المكافأة', 'Approve reward')}</button>
        <button type="button" style={button} disabled={locked} onClick={cancel}>{t('إلغاء', 'Cancel')}</button>
      </div>
    </div>
  );
};

const RewardCard = ({ deal, edit, disabled, locked, result, send, toggle, compact }: {
  deal: ReferralDeal; compact: boolean; edit?: Edit; disabled: boolean; locked: boolean;
  result?: SearchResult; send: Send; toggle: (edit: Edit) => void;
}) => {
  const { t, money, date } = useRewardLabels();
  const agreementOpen = edit?.action === 'approve';
  const settlementOpen = edit?.action === 'settle';
  return (
    <li style={{ ...(compact ? row : stack), border, borderRadius: 6, padding: compact ? 8 : 12 }} data-testid={`referral-deal-${deal.id}`}>
      <div style={heading}>
        <strong>{t('الصفقة', 'Deal')} <RecordLink kind="deal" record={deal} testId={`referral-sale-${deal.id}`} /></strong>
        {deal.amount !== null && <strong><bdi>{money(deal.amount)}</bdi></strong>}
      </div>
      <dl style={compact ? { ...row, margin: 0 } : { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 8, margin: 0 }}>
        {[
          { key: 'introducer', label: t('اللي رشّح المشتري', 'Introduced the buyer'), person: deal.introducer },
          { key: 'buyer', label: t('المشتري', 'Buyer'), person: deal.buyer },
          { key: 'recipient', label: t('مستلم المكافأة', 'Reward recipient'), person: deal.recipient },
        ].map(({ key, label, person }) => (
          <div key={key} style={compact ? row : stack}>
            <dt>{label}</dt>
            <dd style={definition}>{person ? <RecordLink kind="person" record={person} testId={`referral-${key}-${deal.id}`} /> : t('لسه ما اتحددش', 'Not set')}</dd>
          </div>
        ))}
      </dl>
      {deal.status !== 'PAID' && <strong>
        {deal.status === 'UNAPPROVED' ? t('المكتب يراجع الاتفاق', 'Office to review the agreement')
          : deal.recipientChanged || !deal.recipient ? t('المكتب يراجع المستلم', 'Office to check the recipient')
          : t('المكتب يدفع للمستلم', 'Office to pay the recipient')}
      </strong>}
      {deal.buyerChanged && (
        <strong>{t('اتغيّر المشتري في الصفقة. المعروض هنا المشتري وقت اعتماد المكافأة.', 'The deal buyer changed. This reward shows the buyer at approval.')}</strong>
      )}
      {deal.recipientChanged && deal.status === 'OWED' && (
        <strong>{t('مستلم المكافأة اتغيّر. راجع الاتفاق قبل الدفع.', 'The recipient changed. Confirm the agreement before paying.')}</strong>
      )}
      {deal.terms && (
        <div>{t('الشروط المتفق عليها', 'Agreed terms')} · <bdi style={{ whiteSpace: 'pre-wrap' }}>{deal.terms}</bdi></div>
      )}
      {deal.status === 'PAID' && (
        <div>{t('تاريخ الدفع', 'Payment date')} · {deal.paidAt
          ? <bdi><time dateTime={deal.paidAt} data-testid={`referral-paid-date-${deal.id}`}>{date(deal.paidAt)}</time></bdi>
          : t('مش مسجّل', 'Unavailable')}</div>
      )}
      {(deal.canApprove || deal.canSettle) && (
        <div style={row}>
          {deal.canApprove && (
            <button type="button" style={button} disabled={disabled || settlementOpen} aria-expanded={agreementOpen}
              data-testid={`referral-${deal.status === 'OWED' ? 'correct' : 'approve'}-${deal.id}`}
              onClick={() => toggle({ action: 'approve', dealId: deal.id })}>
              {deal.status === 'OWED' ? t('صحّح الاتفاق', 'Correct agreement') : t('راجع المكافأة', 'Review reward')}
            </button>
          )}
          {edit && agreementOpen && (
            <AgreementEditor deal={deal} locked={locked} result={result} send={send} cancel={() => toggle(edit)} />
          )}
          {deal.canSettle && (
            <button type="button" style={primary} disabled={disabled || agreementOpen} aria-expanded={settlementOpen}
              data-testid={`referral-settle-${deal.id}`}
              onClick={() => toggle({ action: 'settle', dealId: deal.id })}>
              {t('سجّل دفع تجريبي', 'Record simulated payment')}
            </button>
          )}
          {edit && settlementOpen && (
            <div className="restore-disclosure-focus" style={{ ...stack, border, borderRadius: 6, padding: 12, flexBasis: '100%' }}>
              <span>{t('اتأكد من المبلغ والمستلم قبل تسجيل الدفع التجريبي.', 'Check the amount and recipient before recording the simulated payment.')}</span>
              <div style={row}>
                <button type="button" style={primary} disabled={locked} data-testid="referral-confirm-settlement"
                  onClick={() => void send({ action: 'settle', dealId: deal.id, version: deal.version })}>
                  {t('أكّد الدفع التجريبي', 'Confirm simulated payment')}
                </button>
                <button type="button" style={button} disabled={locked} onClick={() => toggle(edit)}>{t('إلغاء', 'Cancel')}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
};

const requestStatus = { read: 'loading', search: 'searching', approve: 'saving', settle: 'saving' } as const;
type Status = typeof requestStatus[keyof typeof requestStatus] | 'ready' | 'saved' | 'invalid' | 'conflict' | 'forbidden' | { retry: ReferralRequest };

export const ReferralRewards = ({ view, onOpen }: { view: CollectionView; onOpen: (open: boolean) => void }) => {
  const { t, dir, money } = useRewardLabels();
  const title = t('مكافآت الترشيح', 'Referral rewards');
  const [board, setBoard] = useState<ReferralResponse>();
  const [status, setStatus] = useState<Status>('loading');
  const [edit, setEdit] = useState<Edit>();
  const [result, setResult] = useState<SearchResult>();
  const pending = useRef(false);
  const busy = status === 'loading' || status === 'saving' || status === 'searching';
  const locked = busy || status === 'conflict' || typeof status === 'object';
  const changeEdit = (next?: Edit) => {
    setEdit(next);
    if (Boolean(edit) !== Boolean(next)) onOpen(Boolean(next));
    setResult(undefined);
  };
  const send = async (request: ReferralRequest) => {
    if (pending.current) return;
    pending.current = true;
    const nextStatus = requestStatus[request.action ?? 'read'];
    setStatus(nextStatus);
    try {
      const response = await callRoute<ReferralResponse>('/referral', request);
      if (response.error === 'invalid' || response.error === 'conflict') {
        setStatus(response.error);
      } else if (response.error === 'forbidden') {
        setBoard(undefined);
        changeEdit();
        setStatus('forbidden');
      } else if (request.action === 'search') {
        setResult({ query: request.query, people: response.people ?? [] });
        setStatus('ready');
      } else {
        setBoard(response);
        changeEdit();
        setStatus(nextStatus === 'saving' ? 'saved' : 'ready');
      }
    } catch {
      setStatus({ retry: request });
    } finally {
      pending.current = false;
    }
  };
  const read = () => void send({ action: 'read' });
  useEffect(read, []);
  if (view.kind !== 'all' && view.kind !== 'referral') return null;
  const toggle = (next: Edit) => {
    changeEdit(edit ? undefined : next);
    setStatus('ready');
  };

  const unpaid = new Map(board?.obligations.map(({ dealId, amount }) => [dealId, amount]));
  const owed = board?.deals?.filter((deal) => unpaid.has(deal.id) && matches(view, deal.name, 'owed')) ?? [];
  const subtotal = owed.reduce((sum, deal) => sum + (unpaid.get(deal.id) ?? 0), 0);
  const queues = [
    { key: 'unpaid', title: t('مكافآت ترشيح غير مدفوعة', 'Unpaid referral rewards'), empty: t('مفيش مكافآت ترشيح مستحقة دلوقتي.', 'No unpaid referral rewards.'), deals: owed },
    { key: 'unapproved', title: t('مكافآت في انتظار الاعتماد', 'Awaiting approval'), empty: t('مفيش مكافآت في انتظار الاعتماد.', 'No rewards awaiting approval.'), deals: board?.deals?.filter((deal) => deal.status === 'UNAPPROVED' && matches(view, deal.name, 'unapproved')) },
    { key: 'paid', title: t('مكافآت ترشيح مدفوعة', 'Paid referral rewards'), empty: t('مفيش مكافآت ترشيح مدفوعة.', 'No paid referral rewards.'), deals: board?.deals?.filter((deal) => deal.status === 'PAID' && matches(view, deal.name, 'paid')) },
  ];
  return (
    <section aria-label={title} style={{ ...stack, direction: dir, borderTop: border, paddingBlockStart: 12, gap: 12 }}
      data-testid="referral-rewards" onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.repeat && edit && !locked) toggle(edit);
      }}>
      <div style={heading}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{title}</h2>
        <button type="button" style={button} disabled={busy || Boolean(edit && !locked)} data-testid="referral-refresh" onClick={read}>
          {t('حدّث المكافآت', 'Refresh referral rewards')}
        </button>
      </div>
      <div role="status" data-testid="referral-status">
        {status === 'loading' && t('بنحمّل مكافآت الترشيح…', 'Loading referral rewards…')}
        {status === 'searching' && t('بندوّر على الأشخاص…', 'Searching people…')}
        {status === 'saving' && t('بنحفظ المكافأة…', 'Saving referral reward…')}
        {status === 'saved' && t('تم الحفظ.', 'Referral reward saved.')}
        {status === 'forbidden' && t('مكافآت الترشيح مش متاحة بصلاحياتك.', 'You do not have access to referral rewards.')}
      </div>
      {status === 'invalid' && <div role="alert">{t('راجع بيانات المكافأة وحاول تاني.', 'Check the reward details and try again.')}</div>}
      {status === 'conflict' && <div role="alert">{t('المكافأة اتغيّرت. حدّث البيانات وراجعها قبل الحفظ.', 'The reward changed. Refresh and review it before saving.')}</div>}
      {typeof status === 'object' && (
        <div role="alert" style={row}>
          {t('مقدرناش نتأكد من النتيجة. جرّب تاني أو حدّث المكافآت.', 'Could not confirm the result. Retry or refresh the rewards.')}
          <button type="button" style={button} data-testid="referral-retry" onClick={() => void send(status.retry)}>{t('جرّب تاني', 'Retry')}</button>
        </div>
      )}
      {board?.deals && (
        <div style={collectionLayout(view)} data-testid={`referral-${view.mode}`}>
          {queues.map((queue) => (
            <section key={queue.key} aria-label={queue.title} style={{ ...stack, flex: view.mode === 'board' ? '1 1 260px' : 'auto' }} data-testid={`referral-${queue.key}`}>
              <div style={heading}>
                <h3 style={{ margin: 0, fontSize: 14 }}>{queue.title}</h3>
                {queue.key === 'unpaid' && <strong>{t('إجمالي المستحق', 'Unpaid total')} <bdi data-testid="referral-subtotal">{money(subtotal)}</bdi></strong>}
              </div>
              {queue.deals?.length ? (
                <ul style={{ ...stack, padding: 0, margin: 0, listStyle: 'none' }} role="list">
                  {queue.deals.map((deal) => (
                    <RewardCard key={deal.id} deal={deal} compact={view.mode === 'list'} edit={edit?.dealId === deal.id ? edit : undefined} result={result}
                      disabled={locked || Boolean(edit && edit.dealId !== deal.id)} locked={locked} send={send} toggle={toggle} />
                  ))}
                </ul>
              ) : <span>{queue.empty}</span>}
            </section>
          ))}
        </div>
      )}
    </section>
  );
};
