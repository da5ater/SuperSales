import { type BuyerObservation } from 'src/jobs/buyer-history';
import { type MonthRow, type TargetInput } from 'src/jobs/monthly-target';

export const MAX_TARGET = 10_000_000_000;

const defaults = { commission: 30_000, close: 10, held: 30, qualified: 20, buffer: 20 };

export type PlanSettings = {
  mode: 'cash' | 'deals';
  assumptions: typeof defaults;
  custom: boolean;
};

export type TargetSetting = { target: number | null; invalid: boolean };

export const monthlyTarget = (raw: string | undefined): TargetSetting & Partial<PlanSettings> => {
  const [goal, ...values] = (raw ?? '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/[,\s٬]/g, '')
    .split(/[;؛]/);
  if (!goal && !values.length) return { target: null, invalid: false };
  const deals = /^deals:/i.test(goal);
  const number = (text: string) => /^\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN;
  const target = number(goal.replace(/^deals:/i, ''));
  const invalid = { target: null, invalid: true };
  if (!(target > 0 && target <= MAX_TARGET) || (deals && !Number.isInteger(target))) return invalid;
  const setting: TargetSetting & Partial<PlanSettings> = { target, invalid: false };
  if (deals) setting.mode = 'deals';
  if (!values.length) return setting;
  const [commission, close, held, qualified, buffer] = values.map(number);
  if (values.length !== 5 || !(commission >= 0.01 && commission <= MAX_TARGET) || !(buffer >= 0 && buffer <= 100)
    || ![close, held, qualified].every((rate) => rate >= 0.01 && rate <= 100)) return invalid;
  return { ...setting, custom: true, assumptions: { commission, close, held, qualified, buffer } };
};

export type Source = {
  entity: BuyerObservation['entity'];
  id: string;
  at: string;
  amount?: number;
  dealId?: string;
  buyerId?: string;
};

export type Rate = { reached: number; advanced: number };

const conversion = (from: Source[], to: Source[], unknown: Set<string>): Rate | null => {
  const reached = new Map<string, number>();
  for (const row of from) {
    if (row.buyerId) reached.set(row.buyerId, Math.min(reached.get(row.buyerId) ?? Infinity, Date.parse(row.at)));
  }
  if (!reached.size) return null;
  const advanced = new Set<string>();
  for (const row of to) {
    if (row.buyerId && Date.parse(row.at) > (reached.get(row.buyerId) ?? Infinity)) advanced.add(row.buyerId);
  }
  for (const buyerId of unknown) {
    if (!advanced.has(buyerId)) reached.delete(buyerId);
  }
  return reached.size ? { reached: reached.size, advanced: advanced.size } : null;
};

const evidence = ({ month, deals, payments, history }: TargetInput) => {
  const sources: Record<'agreed' | 'closed' | 'receipts' | 'bookings' | 'attendance' | 'qualified' | 'attempts', Source[]> = {
    agreed: [], closed: [], receipts: [], bookings: [], attendance: [], qualified: [], attempts: [],
  };
  const start = Date.parse(month.start);
  const end = Date.parse(month.end);
  const inMonth = (date: string | null): date is string => {
    const time = Date.parse(date ?? '');
    return time >= start && time < end;
  };
  const owners = new Map<string, string>();
  const missing = { qualified: new Set<string>(), attendance: new Set<string>(), closed: new Set<string>() };
  for (const buyer of history?.buyers ?? []) {
    const visits = new Set<string>();
    for (const row of buyer.observations) {
      if (row.kind === 'deal' || row.kind === 'close') owners.set(row.entityId, buyer.id);
      if (!row.occurredAt || row.provenance === 'unknown') {
        if (row.kind === 'stage' && row.status === 'QUALIFIED') missing.qualified.add(buyer.id);
        if (row.entity === 'viewing' && row.status === 'DONE') missing.attendance.add(buyer.id);
        continue;
      }
      if (!inMonth(row.occurredAt)) continue;
      const source = { entity: row.entity, id: row.entityId, at: row.occurredAt, buyerId: buyer.id };
      if (row.kind === 'call') sources.attempts.push(source);
      if (row.kind === 'stage' && row.status === 'QUALIFIED') sources.qualified.push(source);
      if (row.kind === 'booking') sources.bookings.push(source);
      if (row.kind === 'attendance' && row.status === 'DONE' && !visits.has(row.entityId)) {
        sources.attendance.push(source);
        visits.add(row.entityId);
      }
    }
  }
  for (const { id, agreedAt, expected, stage } of deals) {
    if (!id) continue;
    const buyerId = owners.get(id);
    if (stage === 'CLOSED' && buyerId && !Number.isFinite(Date.parse(agreedAt ?? ''))) missing.closed.add(buyerId);
    if (!inMonth(agreedAt)) continue;
    const source: Source = { entity: 'deal', id, at: agreedAt, amount: expected, buyerId };
    sources.agreed.push(source);
    if (stage === 'CLOSED') sources.closed.push(source);
  }
  for (const { id, paidAt, amount, dealId, uncertain } of payments) {
    if (!uncertain && id && amount > 0 && inMonth(paidAt)) sources.receipts.push({ entity: 'dealPayment', id, at: paidAt, amount, dealId });
  }
  return { sources, missing };
};

const roundUp = (value: number) => Math.ceil(value - Number.EPSILON * value * 4);

export const monthlyWorksheet = (input: TargetInput, month: MonthRow, daysLeft: number, today: number) => {
  const { mode = 'cash', assumptions = defaults, custom = false, target } = input;
  const { sources, missing } = evidence(input);
  const measured = {
    close: conversion(sources.attendance, sources.closed, missing.closed),
    held: conversion(sources.qualified, sources.attendance, missing.attendance),
    qualified: conversion(sources.attempts, sources.qualified, missing.qualified),
  };
  const actual = mode === 'cash' ? month.collected : sources.closed.length;
  const gap = target === null || (mode === 'cash' && month.uncertain) ? null : Math.max(0, target - actual);
  const deals = (gap ?? 0) / (mode === 'cash' ? assumptions.commission : 1);
  const held = deals * 100 / assumptions.close;
  const conversations = held * 100 / assumptions.held;
  const attempts = conversations * (100 + assumptions.buffer) / assumptions.qualified;
  return {
    mode, actual, assumptions, custom, measured, sources, gap, historyAvailable: Boolean(input.history),
    done: input.history ? sources.attempts.filter((row) => Date.parse(row.at) >= today).length : null,
    raw: gap === null ? null : { deals, held, conversations, attempts },
    deals: gap === null ? null : roundUp(deals),
    held: gap === null ? null : roundUp(held),
    conversations: gap === null ? null : roundUp(conversations),
    attempts: gap === null ? null : roundUp(attempts),
    daily: gap === null ? null : roundUp(attempts / daysLeft),
  };
};

export type Worksheet = ReturnType<typeof monthlyWorksheet>;
