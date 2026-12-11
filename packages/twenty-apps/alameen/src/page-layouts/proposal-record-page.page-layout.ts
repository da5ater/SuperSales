import { definePageLayout } from 'twenty-sdk/define';

import { PROPOSAL } from 'src/ids';
import { recordPage } from 'src/page-layouts/record-page';

export default definePageLayout(
  recordPage('pageLayout.proposal', 'صفحة الترشيح', PROPOSAL.object, [
    [PROPOSAL.field.buyer, 'المشتري'],
    [PROPOSAL.field.listing, 'العرض'],
  ]),
);
