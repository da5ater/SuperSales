import { definePageLayout } from 'twenty-sdk/define';

import { MEDIA, MEDIA_B99 } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.media', 'صفحة الوسيط', MEDIA.object, [[MEDIA.field.listing, 'العرض'], [MEDIA.field.property, 'العقار'], [MEDIA.field.sends, 'اتبعت لمين'], [MEDIA_B99.post, 'البوست']]));
