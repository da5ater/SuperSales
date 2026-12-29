import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, MARKETING_CAMPAIGN } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING.field.marketingCampaigns, 'marketingCampaigns', 'حملات التسويق', 'IconMovie', 'خطط تصوير العرض. مثال: بيع شقة وسط البلد', {
    object: MARKETING_CAMPAIGN.object,
    field: MARKETING_CAMPAIGN.field.listing,
  }),
  objectUniversalIdentifier: LISTING.object,
});
