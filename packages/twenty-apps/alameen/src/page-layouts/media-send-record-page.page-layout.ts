import { definePageLayout } from 'twenty-sdk/define';

import { MEDIA_SEND } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.mediaSend', 'صفحة الإرسال', MEDIA_SEND.object, [[MEDIA_SEND.field.media, 'الملف'], [MEDIA_SEND.field.person, 'اتبعت لـ']]));
