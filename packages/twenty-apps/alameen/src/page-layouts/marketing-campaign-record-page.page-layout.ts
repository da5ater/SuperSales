import { definePageLayout } from 'twenty-sdk/define';

import { MARKETING_CAMPAIGN, uid } from 'src/ids';
import { frontComponent, recordPage } from 'src/page-layouts/record-page';

const KEY = 'pageLayout.marketingCampaign';
const page = recordPage(KEY, 'صفحة حملة التسويق', MARKETING_CAMPAIGN.object, [
  [MARKETING_CAMPAIGN.field.listing, 'العرض'],
]);
page.tabs[0].widgets[0] = frontComponent(KEY, 'fields', uid('frontComponent.marketingCampaign'), 'البيانات', 0);

export default definePageLayout(page);
