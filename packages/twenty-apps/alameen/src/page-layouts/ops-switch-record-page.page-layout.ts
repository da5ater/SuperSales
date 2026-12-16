import { definePageLayout } from 'twenty-sdk/define';

import { OPS_SWITCH } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.opsSwitch', 'صفحة مفتاح الإيقاف', OPS_SWITCH.object, []));
