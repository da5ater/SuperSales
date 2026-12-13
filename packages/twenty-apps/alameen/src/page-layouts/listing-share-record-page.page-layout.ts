import { definePageLayout } from 'twenty-sdk/define';

import { LISTING_SHARE } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.listingShare', 'صفحة المشاركة', LISTING_SHARE.object, [
    [LISTING_SHARE.field.listing, 'العرض'],
    [LISTING_SHARE.field.office, 'المكتب'],
  ]),
);
