import { type PROPERTY_TYPES } from 'src/fields/property-types';

type PropertyType = (typeof PROPERTY_TYPES)[number][0];

const facts = {
  APARTMENT: ['floor', 'rooms'],
  HOUSE: ['rooms'],
  SHOP: ['floor', 'frontage', 'permittedUse'],
  AGRICULTURAL_LAND: ['irrigation', 'roadAccess'],
  BUILDING_LAND: [],
  BUILDING: [],
  FACTORY: [],
} as const satisfies Record<PropertyType, readonly string[]>;

export type TypeFact = (typeof facts)[PropertyType][number];

export const typeFacts = (type?: string | null): readonly TypeFact[] =>
  type && Object.prototype.hasOwnProperty.call(facts, type) ? facts[type as PropertyType] : facts.APARTMENT;

export const missingTypeFacts = (type: string | null | undefined, values: Partial<Record<TypeFact, unknown>>) =>
  typeFacts(type).filter((field) => {
    const value = values[field];
    return value == null || (typeof value === 'string' && !value.trim());
  });

export const needsFinishing = (type?: string | null) =>
  !type || !['BUILDING_LAND', 'AGRICULTURAL_LAND', 'FACTORY'].includes(type);
