import { definePageLayout } from 'twenty-sdk/define';

import { PAGE_COMMENT } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.pageComment', 'صفحة التعليق', PAGE_COMMENT.object, []));
