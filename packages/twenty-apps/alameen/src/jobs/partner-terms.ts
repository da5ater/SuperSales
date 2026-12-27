export type PartnerDeal = {
  listingId: string | null;
  partnerOfficeId: string | null;
  agreedAt: string;
  updatedAt: string;
  partnerSharePercent: number | null;
  partnerTermsHistory: string | null;
};

export type Share = {
  id: string;
  listingId: string | null;
  officeId: string | null;
  sharedAt: string;
  sharePercent: number | null;
};

export type Agreement = { id: string; sharedAt: string; sharePercent: number };
export type PartnerOverride = { id: string; at: string; percent: number; reason: string };
export type PartnerHistory = {
  listingId: string | null;
  officeId: string;
  original: number;
  copied: Agreement | null;
  overrides: PartnerOverride[];
  confirmation?: { id: string; at: string; replyId: string; amount: number; paidAt: string };
};
export type PartnerTerms = {
  prospective: Agreement | null;
  eligible: Agreement | null;
  history: PartnerHistory | null;
  percent: number | null;
  issue: 'missing' | 'ambiguous' | 'invalid' | null;
  fill: { partnerSharePercent?: number; partnerTermsHistory?: string };
};

const validPercent = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 100 && Number(value.toFixed(1)) === value;
const present = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const validDate = (value: unknown) => present(value) && Number.isFinite(Date.parse(value));

const newest = (shares: readonly Share[], cutoff: number): { agreement: Agreement | null; issue: PartnerTerms['issue'] } => {
  let latest: Share | undefined;
  let tied = false;
  for (const share of shares) {
    if (!validDate(share.sharedAt)) return { agreement: null, issue: 'invalid' };
    const time = Date.parse(share.sharedAt);
    if (time > cutoff) continue;
    if (!latest || time > Date.parse(latest.sharedAt)) {
      latest = share;
      tied = false;
    } else if (time === Date.parse(latest.sharedAt)) tied = true;
  }
  if (tied) return { agreement: null, issue: 'ambiguous' };
  if (!latest || latest.sharePercent === null) return { agreement: null, issue: 'missing' };
  const { id, sharedAt, sharePercent } = latest;
  if (!present(id) || !validPercent(sharePercent)) return { agreement: null, issue: 'invalid' };
  return { agreement: { id, sharedAt, sharePercent }, issue: null };
};

const validChange = (change: PartnerOverride) =>
  change && present(change.id) && validDate(change.at) && validPercent(change.percent) && present(change.reason);

export const overridePartner = (history: PartnerHistory, change: PartnerOverride): PartnerHistory | null => {
  if (!validChange(change)) return null;
  const prior = history.overrides.find(({ id }) => id === change.id);
  if (prior) return prior.percent === change.percent && prior.reason === change.reason ? history : null;
  return { ...history, overrides: [...history.overrides, change] };
};

const readHistory = (raw: string, deal: PartnerDeal): PartnerHistory | null => {
  let parsed: PartnerHistory;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || parsed.listingId !== deal.listingId || parsed.officeId !== deal.partnerOfficeId ||
    !validPercent(parsed.original) || !Array.isArray(parsed.overrides)) return null;
  const { copied, overrides, confirmation } = parsed;
  if (confirmation !== undefined && (!confirmation || !present(confirmation.id) || !present(confirmation.replyId) ||
    !validDate(confirmation.at) || !validDate(confirmation.paidAt) || !Number.isSafeInteger(confirmation.amount) ||
    confirmation.amount <= 0 || !Number.isSafeInteger(confirmation.amount * 1_000_000))) return null;
  if (copied !== null && (!copied || !present(copied.id) || !validDate(copied.sharedAt) ||
    copied.sharePercent !== parsed.original || Date.parse(copied.sharedAt) > Date.parse(deal.agreedAt))) return null;
  if (!overrides.every(validChange) || new Set(overrides.map(({ id }) => id)).size !== overrides.length) return null;
  return parsed;
};

export const partnerTerms = (deal: PartnerDeal, shares: readonly Share[]): PartnerTerms => {
  const { listingId, partnerOfficeId: officeId, partnerSharePercent: given, partnerTermsHistory: raw } = deal;
  const matching = shares.filter((s) => listingId && officeId && s.listingId === listingId && s.officeId === officeId);
  const prospective = newest(matching, Infinity).agreement;
  const { agreement: eligible, issue } = newest(matching, Date.parse(deal.agreedAt));
  const invalid: PartnerTerms = { prospective, eligible, history: null, percent: null, issue: 'invalid', fill: {} };
  if (!officeId || !validDate(deal.agreedAt) || (given !== null && !validPercent(given))) return invalid;

  const fill: PartnerTerms['fill'] = {};
  let history: PartnerHistory | null;
  if (raw !== null && raw !== '') {
    history = readHistory(raw, deal);
    if (!history) return invalid;
    const current = history.overrides[history.overrides.length - 1]?.percent ?? history.original;
    if (given !== null && given !== current) {
      history = overridePartner(history, { id: 'field-' + deal.updatedAt, at: deal.updatedAt, percent: given, reason: 'deal-field' });
      if (!history) return invalid;
      fill.partnerTermsHistory = JSON.stringify(history);
    }
  } else {
    const original = given ?? eligible?.sharePercent;
    if (original === undefined) return { ...invalid, issue };
    history = { listingId, officeId, original, copied: given === null ? eligible : null, overrides: [] };
    fill.partnerTermsHistory = JSON.stringify(history);
  }
  const percent = history.overrides[history.overrides.length - 1]?.percent ?? history.original;
  if (given === null) fill.partnerSharePercent = percent;
  return { prospective, eligible, history, percent, issue: null, fill };
};
