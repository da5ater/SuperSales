// Plain data, so a route or a front component can read the property types without pulling in the object file
// (twenty-sdk/define is stubbed in their bundles).
// [key, Arabic label, color]. Also the choices of a Wish's propertyTypes, so a wish names types by the same keys.
export const PROPERTY_TYPES = [
  ['APARTMENT', 'شقة', 'blue'],
  ['HOUSE', 'بيت', 'turquoise'],
  ['BUILDING_LAND', 'أرض مباني', 'orange'],
  ['AGRICULTURAL_LAND', 'أرض زراعية', 'green'],
  ['SHOP', 'محل', 'purple'],
  ['BUILDING', 'عمارة', 'sky'],
  ['FACTORY', 'مصنع', 'gray'],
] as const;
