import { definePageLayout } from 'twenty-sdk/define';

import { SIGHTING } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(recordPage('pageLayout.sighting', 'صفحة الظهور', SIGHTING.object, [
    [SIGHTING.field.property, 'العقار'],
    [SIGHTING.field.poster, 'اللي نزله'],
  ]));
