import { definePageLayout } from 'twenty-sdk/define';

import { uid } from 'src/ids';
import { marketingTab } from 'src/page-layouts/marketing-tab';

export default definePageLayout({
  universalIdentifier: uid('pageLayout.marketing'),
  name: 'التسويق',
  type: 'STANDALONE_PAGE',
  tabs: [marketingTab('pageLayout.marketing', 0)],
});
