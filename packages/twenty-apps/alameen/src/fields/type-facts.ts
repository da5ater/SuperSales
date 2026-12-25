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

export const knownType = (type?: string | null): type is PropertyType =>
  typeof type === 'string' && Object.prototype.hasOwnProperty.call(facts, type);

export const typeFacts = (type?: string | null): readonly TypeFact[] =>
  knownType(type) ? facts[type] : [];

export const missingTypeFacts = (type: string | null | undefined, values: Partial<Record<TypeFact, unknown>>) =>
  typeFacts(type).filter((field) => {
    const value = values[field];
    return value == null || (typeof value === 'string' && !value.trim());
  });

export const needsFinishing = (type?: string | null) =>
  knownType(type) && ['APARTMENT', 'HOUSE', 'SHOP', 'BUILDING'].includes(type);
