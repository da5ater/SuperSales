import { definePageLayout } from 'twenty-sdk/define';

import { LISTING } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.listing', 'صفحة العرض', LISTING.object, [
    [LISTING.field.property, 'العقار'],
    [LISTING.field.owner, 'المالك'],
  ]));
