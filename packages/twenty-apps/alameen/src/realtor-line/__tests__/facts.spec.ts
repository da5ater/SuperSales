import { describe, expect, it } from 'vitest';

import { extractFacts, floorIn, missingFacts, ownerNameIn, phoneIn } from 'src/realtor-line/facts';

const AREA = 'a1a00000-0000-4000-8000-0000000b1901';
const OTHER = 'a1a00000-0000-4000-8000-0000000b1902';
const areas = [
  { id: AREA, name: 'المنشية (عينة)' },
  { id: OTHER, name: 'وسط البلد - دسوق (عينة)' },
];

describe('phoneIn', () => {
  it('finds the phone when a number sits right before it', () => {
    expect(phoneIn('الدور 3 01099990084')).toBe('+201099990084');
    expect(phoneIn('مالك 1765900000000 ٠١٠٩٩٩٩٠٠٨٤')).toBe('+201099990084');
    expect(phoneIn('رقمه 010 9999 0084')).toBe('+201099990084');
    expect(phoneIn('ب 2000000 و 120 متر الدور 4')).toBeNull();
  });
});

describe('extractFacts', () => {
  it('reads a whole flat from one Arabic message, Arabic-Indic digits and all', () => {
    expect(extractFacts('عندي شقة للبيع في المنشية ١٢٠م ٣ أوض الدور الرابع سوبر لوكس مرخصة ب ٢ مليون، المالك سامي تجربة ٠١٠٩٩٩٩٠٠٨٥', areas)).toEqual({
      dealType: 'SALE',
      propertyType: 'APARTMENT',
      areaId: AREA,
      sizeM2: 120,
      rooms: 3,
      floor: 4,
      finishing: 'SUPER_LUX',
      papers: 'LICENSED',
      price: 2_000_000,
      ownerName: 'سامي تجربة',
      ownerPhone: '+201099990085',
    });
  });

  it('reads each fact on its own, as a reply to a question', () => {
    expect(extractFacts('دور ٤', areas)).toEqual({ floor: 4 });
    expect(extractFacts('أرضي', areas)).toEqual({ floor: 0 });
    expect(extractFacts('الدور التالت', areas)).toEqual({ floor: 3 });
    expect(extractFacts('نص تشطيب', areas)).toEqual({ finishing: 'HALF' });
    expect(extractFacts('على الطوب', areas)).toEqual({ finishing: 'ON_BRICK' });
    expect(extractFacts('غير مرخصة', areas)).toEqual({ papers: 'NONE' });
    expect(extractFacts('متصالح عليها', areas)).toEqual({ papers: 'RECONCILED' });
    expect(extractFacts('١٫٥ مليون', areas)).toEqual({ price: 1_500_000 });
    expect(extractFacts('للايجار ب ٥ الاف في الشهر', areas)).toEqual({ dealType: 'RENT', price: 5_000 });
    expect(extractFacts('رقم المالك 01099990085', areas)).toEqual({ ownerPhone: '+201099990085' });
    expect(extractFacts('في وسط البلد شارع الجيش', areas)).toEqual({ areaId: OTHER, street: 'الجيش' });
  });

  it('reads nothing it was not told: a phone is no price, a plain ارض no type, an unknown word nothing', () => {
    expect(extractFacts('٠١٠٩٩٩٩٠٠٨٥', areas)).toEqual({ ownerPhone: '+201099990085' });
    expect(extractFacts('ارض', areas)).toEqual({});
    expect(extractFacts('صباح الخير', areas)).toEqual({});
    expect(extractFacts('شارع الربيع', areas).dealType).toBeUndefined();
  });
});

describe('the small readers', () => {
  it('reads floors, phones and owner names', () => {
    expect(floorIn(' الدور الاول ')).toBe(1);
    expect(floorIn(' الدور الاخير ')).toBeNull();
    expect(phoneIn('+20 10 9999 0085')).toBe('+201099990085');
    expect(phoneIn('01000000000')).toBeNull();
    expect(ownerNameIn('المالك: سامي تجربة ورقمه ٠١٠٩٩٩٩٠٠٨٥')).toBe('سامي تجربة');
    expect(ownerNameIn('صاحبها الحاج سامي')).toBe('سامي');
    expect(ownerNameIn('شقة ١٢٠ متر')).toBeNull();
  });
});

describe('missingFacts', () => {
  it('asks in the #44 checklist order, the deal after the type and the owner phone last', () => {
    expect(missingFacts({})).toEqual(['propertyType', 'dealType', 'areaId', 'price', 'sizeM2', 'rooms', 'floor', 'finishing', 'papers', 'ownerPhone']);
    expect(missingFacts({ propertyType: 'APARTMENT', dealType: 'SALE', areaId: AREA, price: 1, sizeM2: 1, rooms: 1, floor: 0, finishing: 'LUX', papers: 'NONE' })).toEqual(['ownerPhone']);
  });

  it('asks no rooms, floor or finishing of land', () => {
    expect(missingFacts({ propertyType: 'BUILDING_LAND' })).toEqual(['dealType', 'areaId', 'price', 'sizeM2', 'papers', 'ownerPhone']);
  });
});
