import { egpAmount, egpMoney, type Money } from 'src/jobs/api';
import { median, WINDOW_DAYS, type AreaInput, type Change } from 'src/jobs/market';

type Snapshot = { runId: string; at: string; version: string; value: number | null; inputs: AreaInput[] };
export type Audit = { current: Snapshot; previous: Snapshot | null; priorValue: number | null };
export type AuditedArea = { id: string; medianPricePerM2: Money; priceAudit: Audit | null };
const version = 'area-price-rollup/v1';
const key = (row: AreaInput) => row.kind + row.id;
const same = (a: AreaInput, b: AreaInput) => key(a) === key(b) && a.date === b.date && a.price === b.price &&
  a.unit === b.unit && a.sizeM2 === b.sizeM2 && a.basis === b.basis && a.excluded === b.excluded && a.rate === b.rate;

export const auditChanges = (areas: AuditedArea[], changes: Change[], inputs: Map<string, AreaInput[]>, runId: string, at: string) => {
  const changed = new Map(changes.map(({ id, value }) => [id, value]));
  return areas.flatMap(({ id, medianPricePerM2, priceAudit }) => {
    const priorValue = egpAmount(medianPricePerM2);
    const rows = (inputs.get(id) ?? []).sort((a, b) => key(a).localeCompare(key(b)));
    const old = priceAudit?.current;
    const previous = old?.value === priorValue && Array.isArray(old.inputs) && old.runId ? old : null;
    if (!changed.has(id) && ((!old && !rows.length) || (previous?.version === version &&
      previous.inputs.length === rows.length && rows.every((row, index) => same(row, previous.inputs[index]))))) return [];
    const value = changed.has(id) ? changed.get(id)! : priorValue;
    const current = { runId, at, version, value, inputs: rows };
    return [{ id, value: { medianPricePerM2: egpMoney(value), priceAudit: { current, previous, priorValue } } }];
  });
};

export const explainAudit = (audit: Audit | null, value: number | null) => {
  const current = audit?.current;
  if (!current || !current.runId || current.version !== version || current.value !== value || !Array.isArray(current.inputs)) return null;
  const previous = audit.previous;
  const prior = new Map(previous?.inputs.map((row) => [key(row), row]));
  const inputs = current.inputs.map((row) => {
    const old = prior.get(key(row));
    prior.delete(key(row));
    return { ...row, change: !previous ? null : !old ? 'entered' : same(row, old) ? null : 'changed' };
  });
  const cutoff = Date.parse(current.at) - WINDOW_DAYS * 86_400_000;
  const departed = [...prior.values()].map((row) => ({ ...row, change: Date.parse(row.date) < cutoff ? 'expired' : 'removed' }));
  const raw = median(inputs.flatMap(({ rate }) => rate === null ? [] : [rate]));
  return { ...current, raw, inputs, departed, previous, priorValue: audit.priorValue };
};
