import { definePageLayout } from 'twenty-sdk/define';

import { LISTING_QUESTION } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.listingQuestion', 'صفحة السؤال', LISTING_QUESTION.object, [[LISTING_QUESTION.field.listing, 'العرض'], [LISTING_QUESTION.field.askedBy, 'سأله']]));
