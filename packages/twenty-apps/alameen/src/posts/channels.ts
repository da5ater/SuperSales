// Plain data, so the per-post report can name a channel without pulling in post.object.ts (twenty-sdk/define is
// stubbed in route and front-component bundles). [key, Arabic label, color], in the select's order.
export const POST_CHANNELS = [
  ['FB_PAGE', 'صفحة فيسبوك', 'blue'],
  ['INSTAGRAM', 'إنستجرام', 'pink'],
  ['TIKTOK', 'تيك توك', 'gray'],
  ['WHATSAPP_STATUS', 'حالة واتساب', 'green'],
  ['FB_GROUP', 'جروب فيسبوك', 'sky'],
] as const;
