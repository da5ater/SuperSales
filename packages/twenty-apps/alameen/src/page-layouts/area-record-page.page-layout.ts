import { definePageLayout } from 'twenty-sdk/define';

import { AREA } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.area', 'صفحة المنطقة', AREA.object, [[AREA.field.properties, 'العقارات']]));
