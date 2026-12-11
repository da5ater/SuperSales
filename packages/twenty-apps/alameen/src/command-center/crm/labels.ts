import { type Price } from 'src/command-center/contract';
import { isolate } from 'src/command-center/emit';
import { BUYER_STAGES } from 'src/fields/person-buyer-stage.field';
import { SELLER_STAGES } from 'src/fields/person-seller-stage.field';
import { type Money } from 'src/jobs/api';

export type Side = 'buyer' | 'seller';

const STAGE_LABEL: Record<Side, Record<string, string>> = {
  buyer: Object.fromEntries(BUYER_STAGES.map(([key, label]) => [key, label])),
  seller: Object.fromEntries(SELLER_STAGES.map(([key, label]) => [key, label])),
};
export const stage = (side: Side, key: string | null) => (key === null ? 'من غير مرحلة' : (STAGE_LABEL[side][key] ?? key));
export const price = (p: Price) =>
  p.amount === null ? 'من غير سعر' : `${p.amount.toLocaleString('en-US')} ${p.currency === 'EGP' || p.currency === null ? 'ج' : p.currency}`;

// "<what happened>: <name>", or the line alone when the record had no name yet: a record made with New in
// Twenty's UI is saved empty and named afterwards, so its created event carries ''. The row's الشخص / العرض
// link shows the record's current name either way.
export const about = (line: string, name: string) => (name.trim() ? `${line}: ${isolate(name)}` : line);

// A record's money field as a Price in whole pounds (or its own currency); null amount when empty.
export const toPrice = (money: Money): Price => ({
  amount: money?.amountMicros === null || money?.amountMicros === undefined ? null : Number(money.amountMicros) / 1_000_000,
  currency: money?.currencyCode ?? null,
});
