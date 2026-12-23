import { type Money } from 'src/jobs/api';
import { QIRAT_M2, type PriceUnit } from 'src/jobs/market';

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const units = { PER_M2: 'للمتر', TOTAL: 'إجمالي', PER_QIRAT: 'للقيراط' };

export const unitLabel = (unit: PriceUnit) => units[unit] || 'الوحدة مش مسجّلة';

const amount = (money: Money) => {
  const raw = money?.amountMicros;
  if (raw == null || String(raw).trim() === '' || !Number.isFinite(Number(raw))) return null;
  return Number(raw) / 1_000_000;
};

export const exact = (money: Money) => {
  const value = amount(money);
  if (value === null) return 'مش مسجّل';
  return `${number.format(value)} ${money?.currencyCode === 'EGP' ? 'جنيه' : money?.currencyCode || '(العملة مش مسجّلة)'}`;
};

export const calculation = (money: Money, unit: PriceUnit, size: number | null) => {
  const value = amount(money);
  const label = units[unit];
  if (!label || value === null || money?.currencyCode !== 'EGP' || value <= 0) return { label, formula: null, result: null };
  if (!size || size <= 0) return { label, formula: null, result: 'محتاجين المساحة عشان نحسب السعر' };
  const total = unit === 'TOTAL';
  const result = total ? value / size : (value * size) / (unit === 'PER_QIRAT' ? QIRAT_M2 : 1);
  const expression = total ? '÷' : '×';
  const divisor = unit === 'PER_QIRAT' ? ` ÷ ${QIRAT_M2}` : '';
  const rounded = total ? Math.round(result) : Math.round(result * 100) / 100;
  return {
    label,
    formula: `${number.format(value)} ${expression} ${number.format(size)}${divisor} ${rounded === result ? '=' : '≈'} ${number.format(rounded)}`,
    result: total ? 'جنيه للمتر' : 'جنيه إجمالي',
  };
};

export const safeUrl = (value: string | null | undefined) => {
  if (!value || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
};

export const mapTarget = (home: { latitude: number | null; longitude: number | null } | null, area: string | null) => {
  const lat = home?.latitude;
  const lon = home?.longitude;
  if (typeof lat === 'number' && Math.abs(lat) <= 90 && typeof lon === 'number' && Math.abs(lon) <= 180) {
    return { href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`, label: 'موقع العقار المسجّل' };
  }
  return area?.trim()
    ? { href: `https://www.openstreetmap.org/search?query=${encodeURIComponent(area.trim())}`, label: 'بحث عن المنطقة بس، مش مكان العقار' }
    : null;
};
