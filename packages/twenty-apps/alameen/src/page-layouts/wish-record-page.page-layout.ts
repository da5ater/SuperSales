import { definePageLayout } from 'twenty-sdk/define';

import { WISH } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';
import { WISH_FIELDS_VIEW } from 'src/views/wish-fields.view';

export default definePageLayout(
  recordPage(
    'pageLayout.wish',
    'صفحة الطلب',
    WISH.object,
    [
      [WISH.field.buyer, 'المشتري'],
      [WISH.field.wishAreas, 'المناطق'],
      [WISH.field.matches, 'المطابقات'],
    ],
    { fieldsViewId: WISH_FIELDS_VIEW },
  ),
);
