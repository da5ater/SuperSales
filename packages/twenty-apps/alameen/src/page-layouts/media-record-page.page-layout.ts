import { definePageLayout } from 'twenty-sdk/define';

import { MEDIA } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.media', 'صفحة الوسيط', MEDIA.object, [[MEDIA.field.listing, 'العرض'], [MEDIA.field.property, 'العقار'], [MEDIA.field.sends, 'اتبعت لمين']]));
