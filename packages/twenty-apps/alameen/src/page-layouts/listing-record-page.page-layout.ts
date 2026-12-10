import { definePageLayout } from 'twenty-sdk/define';

import { LISTING, LISTING_B9 } from 'src/ids';
import { listTab, recordPage, relationTable } from 'src/page-layouts/record-page';
import { LISTING_FIELDS_VIEW } from 'src/views/listing-fields.view';
import { LISTING_PHOTOS_VIEW } from 'src/views/listing-photos.view';
import { LISTING_POSTS_VIEW } from 'src/views/listing-posts.view';
import { LISTING_QUESTIONS_VIEW } from 'src/views/listing-questions-table.view';
import { LISTING_VIDEOS_VIEW } from 'src/views/listing-videos.view';

const KEY = 'pageLayout.listing';

// The فيفيا tab: everything Vivia answers from about this listing, one table under the other. The photos and
// videos are two views of the one media relation.
export default definePageLayout(
  recordPage(
    KEY,
    'صفحة العرض',
    LISTING.object,
    [
      [LISTING.field.property, 'العقار'],
      [LISTING.field.owner, 'المالك'],
    ],
    {
      fieldsViewId: LISTING_FIELDS_VIEW,
      extraTabs: [
        listTab(KEY, 'vivia', 'فيفيا', 'IconRobot', 150, [
          relationTable(KEY, 'photos', LISTING_B9.media, LISTING_PHOTOS_VIEW, 'الصور', 0),
          relationTable(KEY, 'videos', LISTING_B9.media, LISTING_VIDEOS_VIEW, 'الفيديوهات', 1),
          relationTable(KEY, 'posts', LISTING_B9.posts, LISTING_POSTS_VIEW, 'البوستات', 2),
          relationTable(KEY, 'questions', LISTING_B9.questions, LISTING_QUESTIONS_VIEW, 'الأسئلة', 3),
        ]),
      ],
    },
  ),
);
