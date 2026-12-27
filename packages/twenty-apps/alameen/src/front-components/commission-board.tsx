import { useEffect, useRef, useState } from 'react';
import { AppPath, navigate } from 'twenty-sdk/front-component';
import { v4 } from 'uuid';

import { callRoute } from 'src/front-components/app-route';
import {
  CollectionRows, kinds, matches, Outstanding, statuses, useStatusLabels, type CollectionStatus, type CollectionView,
} from 'src/front-components/commission-view';
import { PartnerBoard } from 'src/front-components/partner-board';
import { ReferralRewards } from 'src/front-components/referral-rewards';
import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import {
  commissionTotals, isFuturePayment, type CommissionDeal, type CommissionPayment, type CommissionRequest, type CommissionResponse,
} from 'src/jobs/commission';
import { type Side } from 'src/jobs/deal-money';
import { asciiDigits } from 'src/jobs/phone';

const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const line = { ...row, justifyContent: 'space-between' } as const;
const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const border = '1px solid #94a3b877';
const field = {
  font: 'inherit', color: 'inherit', background: 'transparent', boxSizing: 'border-box', border, borderRadius: 6,
  padding: '6px 10px', minHeight: 40, minWidth: 0, maxWidth: '100%',
} as const;
const button = { ...field, cursor: 'pointer', whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;
const primary = { ...button, color: '#fff', background: '#126456', border: '1px solid #126456' };
const sides = ['buyer', 'seller'] as const;
const purposes = ['BUYER_COMMISSION', 'SELLER_COMMISSION', 'DEPOSIT'] as const;
const cairo = { timeZone: 'Africa/Cairo' };

const useLabels = () => {
  const { t, locale, dir } = useOfficeLanguage();
  return {
    t, dir,
    money: (n: number | null) => n === null ? t('غير محدد', 'Unknown') : `${n.toLocaleString(locale)} ${t('ج', 'EGP')}`,
    date: (iso: string) => Number.isFinite(Date.parse(iso))
      ? new Date(iso).toLocaleDateString(locale, cairo) : t('التاريخ مش مسجّل', 'Date unknown'),
    side: { buyer: t('المشتري', 'Buyer'), seller: t('البايع', 'Seller') },
    purpose: {
      BUYER_COMMISSION: t('عمولة من المشتري', 'Buyer commission'),
      SELLER_COMMISSION: t('عمولة من البايع', 'Seller commission'),
      DEPOSIT: t('عربون', 'Deposit'),
    },
    totals: { expected: t('المتوقع', 'Expected'), collected: t('اتحصّل', 'Collected'), outstanding: t('الباقي', 'Outstanding') },
  };
};

const Totals = ({ deal, compact = false }: { deal: CommissionDeal; compact?: boolean }) => {
  const { t, money, totals } = useLabels();
  const amounts = commissionTotals(deal);
  return (
    <span style={{ ...(compact ? row : stack), gap: compact ? 12 : 2, width: compact ? 'auto' : '100%', fontVariantNumeric: 'tabular-nums' }}>
      {(['expected', 'collected', 'outstanding'] as const).map((key) => (
        <span key={key} style={line}>
          {key === 'outstanding' && (deal.buyer.uncollected === null || deal.seller.uncollected === null)
            ? t('الباقي المؤكد', 'Known outstanding') : totals[key]}
          <bdi style={{ fontWeight: key === 'outstanding' ? 600 : 400 }} data-testid={`commission-${key}`}>{money(amounts[key])}</bdi>
        </span>
      ))}
      {amounts.uncertain && <strong data-testid={`commission-review-${deal.id}`}>
        {t('في دفعة مختلف عليها. راجع سجلها قبل التحصيل.', 'Disputed receipt. Check the history before collecting.')}
      </strong>}
    </span>
  );
};

const initialView: CollectionView = { mode: 'board', kind: 'all', status: 'all', query: '' };

const ViewControls = ({ view, change, locked }: {
  view: CollectionView; change: (next: CollectionView) => void; locked: boolean;
}) => {
  const { t, dir } = useOfficeLanguage();
  const labels = useStatusLabels();
  const modeLabels = { board: t('لوحة', 'Board'), list: t('قائمة', 'List') };
  const kindLabels = {
    all: t('كل المستحقات', 'All obligations'),
    incoming: t('عمولات لينا', 'Incoming commissions'),
    partner: t('مستحقات الشركاء', 'Partner balances'),
    referral: t('مكافآت الترشيح', 'Referral rewards'),
  };
  const search = (event: unknown) => change({ ...view, query: readSerializedValue(event) ?? '' });
  return (
    <div style={{ ...row, alignItems: 'end' }}>
      <div role="group" aria-label={t('طريقة العرض', 'View')} style={row}>
        {(['board', 'list'] as const).map((mode) => (
          <button key={mode} type="button" data-testid={`commission-view-${mode}`}
            aria-label={view.mode === mode ? t(`${modeLabels[mode]}، محددة`, `${modeLabels[mode]}, selected`) : modeLabels[mode]}
            style={view.mode === mode ? primary : button} onClick={() => change({ ...view, mode })}>
            <span style={{ fontWeight: view.mode === mode ? 600 : 400 }}>
              {modeLabels[mode]}
            </span>
          </button>
        ))}
      </div>
      <label style={{ ...stack, flex: '1 1 160px' }}>
        {t('اسم الصفقة', 'Deal name')}
        <input style={{ ...field, direction: dir }} value={view.query} disabled={locked}
          data-testid="commission-filter-query" onInput={search} onChange={search} />
      </label>
      <label style={{ ...stack, flex: '1 1 160px' }}>
        {t('النوع', 'Type')}
        <select style={field} data-testid="commission-filter-kind" disabled={locked} value={view.kind} onChange={(event) => {
          const kind = kinds.find((key) => key === readSerializedValue(event));
          if (kind) change({ ...view, kind });
        }}>
          {kinds.map((key) => <option key={key} value={key}>{kindLabels[key]}</option>)}
        </select>
      </label>
      <label style={{ ...stack, flex: '1 1 160px' }}>
        {t('الحالة', 'Status')}
        <select style={field} data-testid="commission-filter-status" disabled={locked} value={view.status} onChange={(event) => {
          const status = statuses.find((key) => key === readSerializedValue(event));
          if (status) change({ ...view, status });
        }}>
          {statuses.map((key) => <option key={key} value={key}>{labels[key]}</option>)}
        </select>
      </label>
      <button type="button" style={button} data-testid="commission-filter-clear" disabled={locked}
        onClick={() => change({ ...initialView, mode: view.mode })}>{t('مسح الفلاتر', 'Clear filters')}</button>
    </div>
  );
};

const incomingStatus = (deal: CommissionDeal): CollectionStatus => {
  const { expected, collected, outstanding, uncertain } = commissionTotals(deal);
  if (uncertain || expected === null || sides.some((key) => deal[key].status === 'OVERPAID')) return 'review';
  if (!expected) return 'notDue';
  if (outstanding === 0) return 'collected';
  return collected > 0 ? 'partial' : 'expected';
};

const Incoming = ({ deals, view, open }: { deals: CommissionDeal[]; view: CollectionView; open: (id: string) => void }) => {
  const { t, side, money } = useLabels();
  const rows = deals.map((item) => ({ item, status: incomingStatus(item) }))
    .filter(({ item, status }) => matches(view, item.name, status));
  const amounts = rows.flatMap(({ item }) => sides.map((key) => item[key].uncollected));
  const compact = view.mode === 'list';
  return (
    <>
      <div style={line}>
        {t('إجمالي العمولة المعروفة اللي لسه هتتحصّل', 'Known commission outstanding')}
        <Outstanding amounts={amounts} testId="commission-subtotal" money={money} />
      </div>
      {!rows.length && <span>{deals.length ? t('مفيش صفقات مطابقة', 'No matching deals') : t('مفيش صفقات لسه', 'No deals yet')}</span>}
      <CollectionRows view={view} section="commission" rows={rows} columns={['expected', 'partial', 'collected', 'review', 'notDue']}
        render={(deal, status) => (
          <button key={deal.id} type="button" data-testid={`commission-card-${deal.id}`} onClick={() => open(deal.id)}
            style={{ ...button, ...(compact ? line : stack), textAlign: 'start', width: '100%', padding: compact ? 8 : 12 }}>
            <strong><bdi>{deal.name || t('صفقة من غير اسم', 'Unnamed deal')}</bdi>{compact && ` · ${status}`}</strong>
            <Totals deal={deal} compact={compact} />
            {sides.map((key) => {
              const terms = deal[key];
              return (
                <span key={key}>
                  {side[key]} {terms.personName && <bdi>{terms.personName}</bdi>} · {terms.source === 'unknown'
                    ? t('اتفاق غير محدد', 'Terms unknown')
                    : terms.agreed !== null
                      ? <>{t('اتفاق', 'Agreed')} <bdi>{money(terms.agreed)}</bdi></>
                      : <>{t('نسبة', 'Rate')} <bdi>{terms.percent}%</bdi></>}
                  {terms.uncollected === null ? <> · {t('المكتب يراجع المبلغ', 'Office to check amount')}</>
                    : terms.uncollected > 0 && <> · {t('عليه', 'Owes')} <bdi>{money(terms.uncollected)}</bdi></>}
                  {terms.status === 'OVERPAID' && <> · {t('دفع زيادة', 'Overpaid')}</>}
                </span>
              );
            })}
          </button>
        )} />
    </>
  );
};

type Edit =
  | { action: 'terms'; side: Side }
  | { action: 'add' }
  | { action: 'correct' | 'reverse'; payment: CommissionPayment };

const wholePounds = (value: string) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value) * 1_000_000);

const Editor = ({ deal, edit, disabled, save, cancel }: {
  deal: CommissionDeal; edit: Edit; disabled: boolean; save: (request: CommissionRequest) => void; cancel: () => void;
}) => {
  const { t, side, purpose, money, date } = useLabels();
  const [id] = useState(() => v4());
  const [kind, setKind] = useState('');
  const [day, setDay] = useState(() => new Date().toLocaleDateString('sv-SE', cairo));
  const [amount, setAmount] = useState(edit.action === 'correct' ? String(edit.payment.amount) : '');
  const terms = edit.action === 'terms' ? deal[edit.side] : null;
  const [rate, setRate] = useState(String(terms?.percent ?? ''));
  const [agreed, setAgreed] = useState(String(terms?.agreed ?? ''));
  const validAmount = wholePounds(amount) && Number(amount) > 0;
  const request = (): CommissionRequest | null => {
    const dealId = deal.id;
    if (edit.action === 'terms') {
      if (!/^\d+(\.\d{1,2})?$/.test(rate) || Number(rate) > 100 || (agreed !== '' && !wholePounds(agreed))) return null;
      return { action: 'terms', dealId, updatedAt: deal.updatedAt, side: edit.side, percent: Number(rate), agreed: agreed === '' ? null : Number(agreed) };
    }
    if (edit.action === 'add') {
      const selected = purposes.find((value) => value === kind);
      if (!selected || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !validAmount) return null;
      return { action: 'add', id, dealId, purpose: selected, amount: Number(amount), paidAt: day + 'T12:00:00.000Z' };
    }
    if (edit.action === 'correct' && (!validAmount || Number(amount) === edit.payment.amount)) return null;
    return { action: edit.action, id, dealId, paymentId: edit.payment.id, updatedAt: edit.payment.updatedAt, amount: edit.action === 'reverse' ? 0 : Number(amount) };
  };
  const command = request();
  const input = (key: string, label: string, value: string, set: (text: string) => void) => {
    const change = (event: unknown) => {
      const next = readSerializedValue(event);
      if (next !== undefined) set(asciiDigits(next).replace('٫', '.'));
    };
    return (
      <label style={{ ...stack, flex: '1 1 140px' }}>
        {label}
        <input style={{ ...field, direction: 'ltr' }} data-testid={`commission-${key}`} disabled={disabled} value={value}
          inputMode={key === 'percent' ? 'decimal' : 'numeric'} onInput={change} onChange={change} />
      </label>
    );
  };
  return (
    <div style={{ ...stack, border, borderRadius: 6, padding: 12 }} data-testid="commission-editor">
      {edit.action === 'terms' ? (
        <>
          <strong>{t('عمولة', 'Commission')} · {side[edit.side]}</strong>
          <div style={row}>
            {input('percent', t('النسبة %', 'Rate %'), rate, setRate)}
            {input('agreed', t('المبلغ المتفق عليه بالجنيه', 'Agreed amount in EGP'), agreed, setAgreed)}
          </div>
          <span>{t('المبلغ المتفق عليه حتى لو صفر بيلغي حساب النسبة. سيبه فاضي عشان تستخدم النسبة من ٠ لـ١٠٠٪.', 'An agreed amount, even zero, overrides the rate. Clear it to use the rate (0–100%).')}</span>
        </>
      ) : (
        <>
          {edit.action === 'add' ? (
            <div style={row}>
              <label style={{ ...stack, flex: '1 1 180px' }}>
                {t('دفعة إيه', 'Payment type')}
                <select style={field} data-testid="commission-purpose" disabled={disabled} value={kind}
                  onChange={(e) => setKind(readSerializedValue(e) ?? '')}>
                  <option value="">{t('اختار نوع الدفعة', 'Choose payment type')}</option>
                  {purposes.map((p) => <option key={p} value={p}>{purpose[p]}</option>)}
                </select>
              </label>
              <label style={{ ...stack, flex: '1 1 160px' }}>
                {t('يوم الدفع بتوقيت القاهرة', 'Payment date in Cairo')}
                <input type="date" max={new Date().toLocaleDateString('sv-SE', cairo)} style={field} data-testid="commission-date" disabled={disabled} value={day}
                  onChange={(e) => setDay(readSerializedValue(e) ?? '')} />
              </label>
            </div>
          ) : (
            <strong>{purpose[edit.payment.purpose]} · <bdi>{date(edit.payment.paidAt)}</bdi> · <bdi>{money(edit.payment.amount)}</bdi></strong>
          )}
          {edit.action === 'reverse'
            ? <span>{t('هنخصم الدفعة من التحصيل ونحتفظ بسجلها. متأكد؟', 'Remove this receipt from collections and keep its history?')}</span>
            : input('amount', edit.action === 'correct' ? t('المبلغ الصحيح بالجنيه', 'Corrected amount in EGP') : t('المبلغ بالجنيه', 'Amount in EGP'), amount, setAmount)}
        </>
      )}
      {!command && <span role="status">{t('راجع الاختيارات. اكتب المبلغ بالجنيه من غير كسور والنسبة لحد رقمين بعد العلامة.', 'Check the fields. Use whole EGP and up to two decimal places for the rate.')}</span>}
      <div style={row}>
        <button type="button" style={{ ...primary, opacity: disabled || !command ? 0.55 : 1 }} data-testid="commission-save" disabled={disabled || !command}
          onClick={() => command && save(command)}>{edit.action === 'reverse' ? t('تأكيد الإلغاء', 'Confirm reversal') : t('حفظ', 'Save')}</button>
        <button type="button" style={button} data-testid="commission-cancel" disabled={disabled} onClick={cancel}>{t('رجوع', 'Cancel')}</button>
      </div>
    </div>
  );
};

const Detail = ({ deal, start }: { deal: CommissionDeal; start: (edit: Edit) => void }) => {
  const { t, money, side, purpose, date } = useLabels();
  return (
    <>
      <div style={{ ...row, alignItems: 'stretch' }}>
        {sides.map((key) => {
          const terms = deal[key];
          return (
            <div key={key} style={{ ...stack, flex: '1 1 220px', borderTop: border, paddingTop: 8 }} data-testid={`commission-side-${key}`}>
              <strong>{side[key]} {terms.personName && <bdi>{terms.personName}</bdi>}</strong>
              {terms.status === 'OTHER_CURRENCY'
                ? t('راجع العملة في الصفقة والدفعات.', 'Check the currency on the deal and payments.')
                : <>
                  {terms.agreed === null
                    ? <bdi style={{ direction: 'ltr' }}>{money(deal.soldPrice)} × {terms.percent}% = {money(terms.expected)}</bdi>
                    : <span>{t('اتفقنا على', 'Agreed amount')} <bdi>{money(terms.agreed)}</bdi> {t('بدل', 'instead of')} <bdi>{terms.percent}%</bdi></span>}
                  <span>{t('اتحصّل', 'Collected')} <bdi>{money(terms.collected)}</bdi> · {t('الباقي', 'Owes')} <bdi>{money(terms.uncollected)}</bdi></span>
                  {terms.status === 'OVERPAID' && <strong>{t('دفع زيادة', 'Overpaid')}</strong>}
                  <button type="button" style={button} data-testid={`commission-edit-${key}`} onClick={() => start({ action: 'terms', side: key })}>
                    {t(`تعديل عمولة ${side[key]}`, `Edit ${side[key].toLowerCase()} terms`)}
                  </button>
                </>}
            </div>
          );
        })}
      </div>
      <div style={line}>
        <strong>{t('الدفعات', 'Payments')}</strong>
        <button type="button" style={primary} data-testid="commission-add" onClick={() => start({ action: 'add' })}>{t('سجّل دفعة', 'Record payment')}</button>
      </div>
      <span>{t('العربون ونصيب الشريك مش داخلين في التحصيل. التواريخ بتوقيت القاهرة.', 'Deposits and partner payouts are excluded from commission receipts. Dates are in Cairo time.')}</span>
      {!deal.payments.length && <span>{t('مفيش دفعات لسه', 'No payments yet')}</span>}
      {deal.payments.map((payment) => (
        <div key={payment.id} data-testid={`commission-payment-${payment.id}`} style={{ ...stack, borderTop: border, paddingTop: 8 }}>
          <div style={line}>
            <button type="button" style={button} onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'dealPayment', objectRecordId: payment.id })}>
              {purpose[payment.purpose]} · <bdi>{date(payment.paidAt)}</bdi>
            </button>
            <strong><bdi>{money(payment.amount)}</bdi></strong>
          </div>
          {isFuturePayment(payment.paidAt) && <span>{t('تاريخ الدفعة لسه مجاش، مش داخلة في الإجمالي.', 'Future payment excluded from totals.')}</span>}
          {payment.history === null && <span role="alert" data-testid={`commission-dispute-${payment.id}`}>
            {t('سجل الدفعة مش مطابق. راجعه قبل التصحيح.', 'Disputed receipt. Check the history before making changes.')}
          </span>}
          {(payment.history ?? payment.conflictingHistory)?.map((change) => (
            <span key={change.id} data-testid={`commission-change-${change.id}`}>
              <bdi>{date(change.at)}</bdi> · {change.after === 0 ? t('اتلغت', 'Reversed') : t('اتصححت', 'Corrected')} · <bdi style={{ direction: 'ltr' }}>
                <bdi>{money(change.before)}</bdi> → <bdi>{money(change.after)}</bdi>
              </bdi>
            </span>
          ))}
          {payment.history && payment.amount > 0 && payment.purpose !== 'DEPOSIT' && !isFuturePayment(payment.paidAt) && (
            <div style={row}>
              <button type="button" style={button} data-testid={`commission-correct-${payment.id}`}
                onClick={() => start({ action: 'correct', payment })}>{t('تصحيح المبلغ', 'Correct amount')}</button>
              <button type="button" style={button} data-testid={`commission-reverse-${payment.id}`}
                onClick={() => start({ action: 'reverse', payment })}>{t('إلغاء الدفعة', 'Reverse receipt')}</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
};

type Status = 'loading' | 'saving' | 'ready' | 'saved' | 'forbidden' | 'invalid' | 'conflict' | { retry: CommissionRequest };

export const Commission = () => {
  const { dir, t } = useOfficeLanguage();
  const [view, setView] = useState(initialView);
  const [partnerOpen, setPartnerOpen] = useState(false);
  const [rewardOpen, setRewardOpen] = useState(false);
  const [deals, setDeals] = useState<CommissionDeal[]>([]);
  const [selected, setSelected] = useState<string>();
  const [edit, setEdit] = useState<Edit>();
  const [status, setStatus] = useState<Status>('loading');
  const pending = useRef(false);
  const deal = deals.find((item) => item.id === selected);
  const busy = status === 'loading' || status === 'saving';
  const send = async (request: CommissionRequest) => {
    if (pending.current) return;
    pending.current = true;
    const reading = request.action === 'read';
    setStatus(reading ? 'loading' : 'saving');
    try {
      const answer = await callRoute<CommissionResponse>('/commission', request);
      if (answer.error === 'retry') {
        setStatus({ retry: request });
      } else if (answer.error === 'invalid' || answer.error === 'conflict') {
        setStatus(answer.error);
      } else if (answer.error === 'forbidden' || !answer.deals) {
        setDeals([]);
        setSelected(undefined);
        setEdit(undefined);
        setStatus('forbidden');
      } else {
        setDeals(answer.deals);
        setEdit(undefined);
        setStatus(reading ? 'ready' : 'saved');
      }
    } catch {
      setStatus({ retry: request });
    } finally {
      pending.current = false;
    }
  };
  const read = () => void send({ action: 'read' });
  useEffect(read, []);
  const changeEditor = (next?: Edit) => {
    setStatus('ready');
    setEdit(next);
  };
  const back = () => {
    setStatus('ready');
    setSelected(undefined);
  };
  return (
    <div style={{ ...stack, direction: dir, padding: 12, lineHeight: 1.55, fontSize: 14, overflowWrap: 'anywhere' }} dir={dir}
      data-testid="commission" onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.repeat || busy || status === 'conflict' || typeof status === 'object') return;
        if (edit) changeEditor();
        else if (deal) back();
      }}>
      <div style={line}>
        {deal && !edit && <button type="button" style={button} data-testid="commission-back" disabled={busy} onClick={back}>{t('كل الصفقات', 'All deals')}</button>}
        {deal && <strong><bdi>{deal.name || t('صفقة من غير اسم', 'Unnamed deal')}</bdi></strong>}
        {!edit && !deal && <strong>{t('عمولة الصفقات', 'Deal commissions')}</strong>}
        {!edit && deal && <button type="button" style={button} data-testid="commission-deal" disabled={busy}
          onClick={() => void navigate(AppPath.RecordShowPage, { objectNameSingular: 'deal', objectRecordId: deal.id })}>{t('افتح الصفقة', 'Open deal')}</button>}
        {(!edit || status === 'conflict' || typeof status === 'object') &&
          <button type="button" style={button} data-testid="commission-refresh" disabled={busy} onClick={read}>{t('تحديث', 'Refresh')}</button>}
      </div>
      <ViewControls view={view} change={setView} locked={Boolean(deal) || partnerOpen || rewardOpen} />
      <div role="status" data-testid="commission-status">
        {status === 'loading' && t('بنراجع الدفعات…', 'Checking payments…')}
        {status === 'saving' && t('بنحفظ وبنحسب العمولة…', 'Saving and recalculating commission…')}
        {status === 'saved' && t('اتحفظت واتحسبت العمولة', 'Saved and recalculated')}
        {status === 'forbidden' && <span data-testid="commission-denied">{t('العمولة مش متاحة بصلاحياتك', 'You do not have access to commissions')}</span>}
      </div>
      {status === 'invalid' && <div role="alert">{t('راجع المبلغ والتاريخ والنسبة.', 'Check the amount, date and rate.')}</div>}
      {status === 'conflict' && <div role="alert">{t('البيانات اتغيّرت. اضغط تحديث وراجعها قبل التعديل.', 'The record changed. Refresh and check it before editing.')}</div>}
      {typeof status === 'object' && (
        <div style={row} role="alert">
          {t('مقدرناش نتأكد من النتيجة. جرّب تاني أو حدّث عشان تراجع المحفوظ.', 'Could not confirm the result. Retry or refresh to check the saved data.')}
          <button type="button" style={button} data-testid="commission-retry" onClick={() => void send(status.retry)}>{t('جرّب تاني', 'Retry')}</button>
        </div>
      )}
      {deal ? (
        <div style={stack} data-testid="commission-detail">
          <Totals deal={deal} />
          {edit
            ? <Editor deal={deal} edit={edit} disabled={busy || status === 'conflict' || typeof status === 'object'} save={send} cancel={() => changeEditor()} />
            : !busy && typeof status !== 'object' && <Detail deal={deal} start={changeEditor} />}
        </div>
      ) : !partnerOpen && !rewardOpen && status === 'ready' && (view.kind === 'all' || view.kind === 'incoming') &&
        <Incoming deals={deals} view={view} open={setSelected} />}
      {!deal && <PartnerBoard key="partners" view={view} onOpen={setPartnerOpen} />}
      {!deal && <ReferralRewards key="referrals" view={view} onOpen={setRewardOpen} />}
    </div>
  );
};
