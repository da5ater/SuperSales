import { definePageLayout } from 'twenty-sdk/define';

import { TYPE_QUESTION } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.typeQuestion', 'صفحة سؤال نوع العقار', TYPE_QUESTION.object, []));
