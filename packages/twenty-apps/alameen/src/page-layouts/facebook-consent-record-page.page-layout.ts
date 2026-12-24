import { definePageLayout } from 'twenty-sdk/define';

import { FACEBOOK_CONSENT } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.facebookConsent', 'طلب ربط فيسبوك', FACEBOOK_CONSENT.object, []));
