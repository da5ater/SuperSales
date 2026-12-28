import { definePageLayout } from 'twenty-sdk/define';

import { MARKETING_CAMPAIGN } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.marketingCampaign', 'صفحة حملة التسويق', MARKETING_CAMPAIGN.object, [
  [MARKETING_CAMPAIGN.field.listing, 'العرض'],
]));
