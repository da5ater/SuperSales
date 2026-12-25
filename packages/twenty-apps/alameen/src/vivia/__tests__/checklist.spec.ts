import { describe, expect, it } from 'vitest';

import { parseFact, progressText } from 'src/vivia/checklist';

describe('listing checklist display', () => {
  it('distinguishes an unchecked listing, a stale score, and a checked result', () => {
    expect(progressText(null, [], false)).toBe('لسه متراجعش');
    expect(progressText(null, ['FLOOR'], false)).toBe('لسه متراجعش');
    expect(progressText(1, [], false)).toBe('محتاج مراجعة');
    expect(progressText(0.75, ['FLOOR'], false)).toBe('محتاج مراجعة');
    expect(progressText(13 / 16, ['FLOOR', 'ROOMS', 'EDITED_VIDEO'], false, 'APARTMENT')).toBe('13/16');
    expect(progressText(1, [], true, 'APARTMENT')).toBe('16/16');
    expect(progressText(9 / 11, ['IRRIGATION', 'ROAD_ACCESS'], false, 'AGRICULTURAL_LAND')).toBe('9/11');
    expect(progressText(9 / 11, ['FLOOR', 'ROOMS'], false, 'AGRICULTURAL_LAND')).toBe('محتاج مراجعة');
  });
  it('preserves entered text, distinguishes zero from no answer and requires a known type', () => {
    expect(parseFact('irrigation', '  ري بالتنقيط  ')).toBe('ري بالتنقيط');
    expect(parseFact('frontage', '0')).toBe('0');
    expect(parseFact('roadAccess', ' ')).toBeNull();
    expect(parseFact('permittedUse', 'x'.repeat(251))).toBeUndefined();
    expect(parseFact('propertyType', '')).toBeUndefined();
    expect(parseFact('propertyType', 'SHOP')).toBe('SHOP');
  });
  it('keeps Arabic zero distinct from clearing, and rejects invalid counts', () => {
    expect(parseFact('floor', ' ٠ ')).toBe(0);
    expect(parseFact('rooms', '٣')).toBe(3);
    expect(parseFact('rooms', '  ')).toBeNull();
    for (const raw of ['٠', '4.2', '1e3', '٣٠٠٠٠٠٠٠٠٠', '-1', '٣ أوض']) expect(parseFact('rooms', raw)).toBeUndefined();
  });
});
