// Plain data, so a route or a front component can read the stage labels without pulling in the field files
// (twenty-sdk/define is stubbed in their bundles).
// [key, Arabic label, color], in board order. The event lines read the labels too.
export const BUYER_STAGES = [
  ['STARTED', 'اتواصل', 'gray'],
  ['QUALIFIED', 'مؤهل', 'sky'],
  ['CALL_BOOKED', 'مكالمة محجوزة', 'blue'],
  ['CALL', 'اتكلمنا', 'turquoise'],
  ['FEE_AGREED', 'وافق على العمولة', 'purple'],
  ['VIEWING', 'معاينة', 'orange'],
  ['DEAL', 'صفقة', 'green'],
  ['LOST', 'ضاع', 'red'],
] as const;

// [key, Arabic label, color], in board order. The event lines read the labels too.
export const SELLER_STAGES = [
  ['STARTED', 'اتواصل', 'gray'],
  ['QUALIFIED', 'مؤهل', 'sky'],
  ['CALL', 'اتكلمنا', 'turquoise'],
  ['SHOOT_BOOKED', 'التصوير محجوز', 'purple'],
  ['LISTED', 'اتعرض', 'green'],
  ['LOST', 'ضاع', 'red'],
] as const;
