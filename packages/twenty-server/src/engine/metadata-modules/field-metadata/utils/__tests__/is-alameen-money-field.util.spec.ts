import { isAlameenMoneyField } from 'src/engine/metadata-modules/field-metadata/utils/is-alameen-money-field.util';

describe('Alameen money fields', () => {
  it.each([
    '79523234-64da-54a0-8318-88f3f086bc4d',
    '661e5e32-72e6-5268-bad4-158839175f80',
    '383c470d-ec68-59ce-a4bc-dd2cdf4a000e',
    '856816d6-fc10-5b7b-ab4c-7578a05e85d2',
    '8149e82e-1a10-54bc-bf7d-662302b6efc2',
    'd069f600-4bb8-5d5f-ac80-a2b3cb07e16d',
    '659f21c1-58cf-543e-80df-0b6f1d52e12c',
    '78b71a83-e469-50dd-9cd0-13e7bd91d3f2',
    '72330ed6-4a33-5863-adfc-6d1971142685',
    '23c70f5a-f3d0-51ad-b63d-6d5b5c083089',
    'b0953662-27ac-56f6-b388-24981fc560ed',
    '7dd14a06-5185-58cd-a465-253495bfae4b',
  ])('protects the financial field %s in native editors', (id) => {
    expect(isAlameenMoneyField(id)).toBe(true);
  });

  it('leaves the buyer introduction editable', () => {
    expect(isAlameenMoneyField('8af69af3-d9d2-557f-83c2-5f77c0b3f891')).toBe(
      false,
    );
  });
});
