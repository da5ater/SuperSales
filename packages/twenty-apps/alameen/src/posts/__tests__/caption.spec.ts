import { describe, expect, it } from 'vitest';

import property from 'src/objects/property.object';
import { draftCaption, FINISHING_LABEL } from 'src/posts/caption';
import { buildViviaContext } from 'src/vivia/context';

const SECRET = ['999777', 'سر المالك', '01099990077', 'ملاحظة سرية', 'خطة التخفيض', '888666', 'سمسار مخفي', 'مكتب منافس'];

// A listing as viviaQuery would read it if it read everything: private fields hold the secrets above.
const listing = {
  id: 'listing-1',
  name: 'شقة تجربة',
  dealType: 'SALE',
  status: 'AVAILABLE',
  lastConfirmedAt: '2026-12-01T00:00:00Z',
  askingPrice: { amountMicros: 1_500_000_000_000, currencyCode: 'EGP' },
  bottomPrice: { amountMicros: 999_777_000_000, currencyCode: 'EGP' },
  netPriceToSeller: { amountMicros: 888_666_000_000, currencyCode: 'EGP' },
  priceDropPlan: 'خطة التخفيض',
  owner: { name: 'سر المالك', phones: { primaryPhoneNumber: '01099990077' } },
  sourcedBy: { name: 'سمسار مخفي' },
  negotiable: true,
  downPaymentPercent: 30,
  installmentYears: 3,
};
const propertyRow = {
  id: 'property-1',
  propertyType: 'APARTMENT',
  area: { name: 'المحطة' },
  sizeM2: 150,
  rooms: 3,
  floor: 4,
  finishing: 'SUPER_LUX',
  lift: 'WORKS',
  notes: 'ملاحظة سرية',
  titleHolder: 'سر المالك',
  marketStatus: 'مكتب منافس',
};

const context = buildViviaContext({ listing, property: propertyRow, media: [], posts: [], questions: [] } as never, new Date('2026-12-10T00:00:00Z'));

describe('draftCaption', () => {
  it('writes the post from sayable fields, with the keyword', () => {
    expect(draftCaption(context, 'عرض 1234')).toBe(
      [
        '🏠 شقة للبيع في المحطة',
        '📐 150 متر · 3 أوض · الدور 4',
        '✨ تشطيب سوبر لوكس · فيه أسانسير',
        '💰 السعر: 1,500,000 جنيه (قابل للتفاوض)',
        '🗓️ مقدم 30% والباقي على 3 سنين',
        '',
        '📩 ابعتلنا كلمة «عرض 1234» على الخاص وهنرد عليك بكل التفاصيل',
      ].join('\n'),
    );
  });

  it('never carries a private field, even when handed the raw rows', () => {
    const fromContext = draftCaption(context, 'عرض 1');
    const fromRaw = draftCaption({ listing, property: propertyRow } as never, 'عرض 1');
    for (const secret of SECRET) {
      expect(fromContext).not.toContain(secret);
      expect(fromRaw).not.toContain(secret);
    }
  });

  it('says rent per month and leaves out what is empty', () => {
    const rent = draftCaption({ listing: { dealType: 'RENT', askingPrice: { amountMicros: 5_000_000_000, currencyCode: 'EGP' } }, property: { floor: 0 } }, 'عرض 2');
    expect(rent.split('\n')).toEqual(['🏠 عقار للإيجار', '📐 الدور الأرضي', '💰 الإيجار: 5,000 جنيه في الشهر', '', '📩 ابعتلنا كلمة «عرض 2» على الخاص وهنرد عليك بكل التفاصيل']);
  });

  it('keeps the finishing words the property field uses', () => {
    const finishing = property.config.fields.find((field) => field.name === 'finishing') as { options: { value: string; label: string }[] };
    const options = finishing.options.map((option) => [option.value, option.label]);
    expect(Object.entries(FINISHING_LABEL)).toEqual(options);
  });
});
