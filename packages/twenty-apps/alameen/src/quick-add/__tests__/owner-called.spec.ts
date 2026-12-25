import { describe, expect, it } from 'vitest';

import { type OwnerCalledInput, parseOwnerCalled, planOwnerCalled } from 'src/quick-add/owner-called';

const AREA_ID = '11111111-2222-4333-8444-555555555555';
const valid = { ownerName: 'صاحب الشقة', phone: '01099990011' };

const parsed = (body: unknown): OwnerCalledInput => {
  const result = parseOwnerCalled(body);
  if (!result.ok) throw new Error(result.reason);
  return result.input;
};

describe('parseOwnerCalled', () => {
  it('fills the defaults when only the required fields are given', () => {
    expect(parsed(valid)).toEqual({
      ownerName: 'صاحب الشقة', phone: '01099990011', propertyType: 'APARTMENT', areaId: null, street: null,
      sizeM2: null, floor: null, dealType: 'SALE', askingPrice: null,
    });
  });

  it('refuses a missing name or phone', () => {
    expect(parseOwnerCalled({ phone: valid.phone }).ok).toBe(false);
    expect(parseOwnerCalled({ ownerName: '   ', phone: valid.phone }).ok).toBe(false);
    expect(parseOwnerCalled({ ownerName: valid.ownerName }).ok).toBe(false);
    expect(parseOwnerCalled(null).ok).toBe(false);
  });

  it('refuses a phone with no key', () => {
    expect(parseOwnerCalled({ ...valid, phone: '12345' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, phone: 'abc' }).ok).toBe(false);
  });

  it('accepts Arabic-Indic digits in the phone and the numbers', () => {
    const input = parsed({ ...valid, phone: '٠١٠٩٩٩٩٠٠١١', sizeM2: '١٢٠', floor: '٣', askingPrice: '١٥٠٠٠٠٠' });
    expect(input).toMatchObject({ sizeM2: 120, floor: 3, askingPrice: 1_500_000 });
  });

  it('ignores hidden floor values on land and keeps an optional floor on houses and shops', () => {
    for (const floor of ['4', '0', 'invalid']) {
      expect(parsed({ ...valid, propertyType: 'AGRICULTURAL_LAND', floor }).floor).toBeNull();
    }
    expect(parsed({ ...valid, propertyType: 'HOUSE', floor: '4' }).floor).toBe(4);
    expect(parsed({ ...valid, propertyType: 'SHOP', floor: '٠' }).floor).toBe(0);
  });

  it('keeps floor 0 (ground) and refuses a negative floor, a zero size and a zero price', () => {
    expect(parsed({ ...valid, floor: '0' }).floor).toBe(0);
    expect(parseOwnerCalled({ ...valid, floor: '-1' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, sizeM2: '0' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, sizeM2: '12.5' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, askingPrice: '0' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, askingPrice: 'كتير' }).ok).toBe(false);
  });

  it('refuses an unknown type, deal type or area id', () => {
    expect(parseOwnerCalled({ ...valid, propertyType: 'CASTLE' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, dealType: 'SWAP' }).ok).toBe(false);
    expect(parseOwnerCalled({ ...valid, areaId: 'not-a-uuid' }).ok).toBe(false);
    expect(parsed({ ...valid, areaId: AREA_ID }).areaId).toBe(AREA_ID);
  });

  it('answers the refusal in Arabic', () => {
    const result = parseOwnerCalled({});
    expect(result.ok === false && /[؀-ۿ]/.test(result.reason)).toBe(true);
  });
});

describe('planOwnerCalled', () => {
  const input = parsed({ ...valid, ownerName: 'محمد علي حسن', phone: '٠١٠٩٩٩٩٠٠١١' });

  it('creates a new owner with a split name, Egyptian phone fields and sellerStage CALL', () => {
    expect(planOwnerCalled(input, null).person).toEqual({
      create: {
        name: { firstName: 'محمد', lastName: 'علي حسن' },
        phones: { primaryPhoneNumber: '1099990011', primaryPhoneCallingCode: '+20', primaryPhoneCountryCode: 'EG' },
        sellerStage: 'CALL',
      },
    });
  });

  it('gives a one-word name an empty last name', () => {
    const plan = planOwnerCalled(parsed({ ...valid, ownerName: 'سعيد' }), null);
    expect('create' in plan.person && plan.person.create.name).toEqual({ firstName: 'سعيد', lastName: '' });
  });

  it.each([null, 'STARTED', 'QUALIFIED', 'LOST'])('moves a reused owner at stage %s to CALL', (sellerStage) => {
    expect(planOwnerCalled(input, { id: 'p1', sellerStage }).person).toEqual({ reuse: 'p1', sellerStage: 'CALL' });
  });

  it.each(['CALL', 'SHOOT_BOOKED', 'LISTED'])('leaves a reused owner at stage %s alone', (sellerStage) => {
    expect(planOwnerCalled(input, { id: 'p1', sellerStage }).person).toEqual({ reuse: 'p1' });
  });

  it('leaves an owner lost as spam lost when they call again', () => {
    expect(planOwnerCalled(input, { id: 'p1', sellerStage: 'LOST', lostReason: 'SPAM' }).person).toEqual({ reuse: 'p1' });
  });

  it('names property and listing "<type> - <area> - <street>", skipping missing parts', () => {
    const full = parsed({ ...valid, propertyType: 'SHOP', areaId: AREA_ID, street: 'شارع النصر' });
    expect(planOwnerCalled(full, null, 'الحي الأول').property.name).toBe('محل - الحي الأول - شارع النصر');
    expect(planOwnerCalled(full, null, 'الحي الأول').listing.name).toBe('محل - الحي الأول - شارع النصر');
    expect(planOwnerCalled(parsed({ ...valid, areaId: AREA_ID }), null, 'الحي الأول').property.name).toBe('شقة - الحي الأول');
    expect(planOwnerCalled(parsed({ ...valid, street: 'شارع النصر' }), null).property.name).toBe('شقة - شارع النصر');
    expect(planOwnerCalled(parsed(valid), null).property.name).toBe('شقة');
  });

  it('carries the property facts and turns the price into EGP micros', () => {
    const plan = planOwnerCalled(parsed({ ...valid, areaId: AREA_ID, sizeM2: 90, floor: 0, askingPrice: 2_500_000, dealType: 'RENT' }), null);
    expect(plan.property).toMatchObject({ propertyType: 'APARTMENT', areaId: AREA_ID, sizeM2: 90, floor: 0 });
    expect(plan.listing).toMatchObject({ dealType: 'RENT', askingPrice: { amountMicros: 2_500_000_000_000, currencyCode: 'EGP' } });
  });

  it('leaves the price empty for SALE when none is given', () => {
    expect(planOwnerCalled(parsed(valid), null).listing).toMatchObject({ dealType: 'SALE', askingPrice: null });
  });
});
