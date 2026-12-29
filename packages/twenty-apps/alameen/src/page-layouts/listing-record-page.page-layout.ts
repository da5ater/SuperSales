import { definePageLayout } from 'twenty-sdk/define';

import {
  LISTING,
  LISTING_B65,
  LISTING_B73,
  LISTING_B9,
  LISTING_BUYERS_WAITING_FRONT_COMPONENT,
  LISTING_GALLERY_FRONT_COMPONENT,
  PRICE_SOURCES_FRONT_COMPONENT,
  SEEN_BY_FRONT_COMPONENT,
  uid,
} from 'src/ids';
import { marketingTab } from 'src/page-layouts/marketing-tab';
import { canvasTab, fieldValue, frontComponent, listTab, recordPage, relationTable } from 'src/page-layouts/record-page';
import { LISTING_FIELDS_VIEW } from 'src/views/listing-fields.view';
import { LISTING_PHOTOS_VIEW } from 'src/views/listing-photos.view';
import { LISTING_POST_MEDIA_VIEW } from 'src/views/listing-post-media.view';
import { LISTING_POST_UPLOAD_VIEW } from 'src/views/listing-post-upload.view';
import { LISTING_POSTS_VIEW } from 'src/views/listing-posts.view';
import { LISTING_QUESTIONS_VIEW } from 'src/views/listing-questions-table.view';
import { SHARES_OF_LISTING_VIEW } from 'src/views/listing-shares-of-listing.view';
import { LISTING_VIDEOS_VIEW } from 'src/views/listing-videos.view';
import { PROPOSALS_OF_LISTING_VIEW } from 'src/views/proposals-of-listing.view';

const KEY = 'pageLayout.listing';

const listingPage = (page: ReturnType<typeof recordPage>) => {
  const detailIds = ['timeline', 'tasks', 'notes', 'files'].map((name) => uid(`${KEY}.tab.${name}`));
  const details = page.tabs.filter((tab) => detailIds.includes(tab.universalIdentifier));
  page.tabs = page.tabs.filter((tab) => !detailIds.includes(tab.universalIdentifier));
  const detailWidgets = details.flatMap((tab) => tab.widgets).map((widget) => ({
    ...widget,
    universalIdentifier: uid(`${KEY}.widget.detailsList.${widget.type.toLowerCase()}`),
  }));
  const allDetails = listTab(KEY, 'details', 'كل التفاصيل', 'IconListDetails', 200, detailWidgets);
  page.tabs.push(allDetails);

  const home = page.tabs[0];
  home.widgets.unshift(frontComponent(KEY, 'priceSources', PRICE_SOURCES_FRONT_COMPONENT, 'السعر ومصادره', 0));
  for (const tab of [home, allDetails]) {
    tab.widgets = tab.widgets.map((widget, row) => ({
      ...widget, gridPosition: { row, column: 0, rowSpan: 1, columnSpan: 12 },
    }));
  }
  return page;
};

// The فيفيا tab: is the listing ready for Vivia and what it lacks, the public photos as a gallery, then
// everything she answers from, one table under the other. The photo and video tables are two views of the
// one media relation; people edit a photo's visibility and shot in the photos table.
export default definePageLayout(listingPage(
  recordPage(
    KEY,
    'صفحة العرض',
    LISTING.object,
    [
      [LISTING.field.property, 'العقار'],
      [LISTING.field.owner, 'المالك'],
      [LISTING.field.sourcedBy, 'مين جاب العرض للمكتب؟'],
    ],
    {
      fieldsViewId: LISTING_FIELDS_VIEW,
      // مستنيين ده (#66): the buyers whose open Matches wait on this listing. شافه: who has opened the listing.
      // Opening the page is what marks the user as having seen it, so a listing opened from a table or a search
      // leaves جديد as well as one opened from its card.
      homeWidgets: [
        {
          universalIdentifier: uid(`${KEY}.widget.buyersWaiting`),
          title: 'مستنيين ده',
          type: 'FRONT_COMPONENT',
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: LISTING_BUYERS_WAITING_FRONT_COMPONENT } as never,
        },
        {
          universalIdentifier: uid(`${KEY}.widget.seenBy`),
          title: 'شافه',
          type: 'FRONT_COMPONENT',
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: SEEN_BY_FRONT_COMPONENT } as never,
        },
      ],
      extraTabs: [
        // The البوست tab (#99): the brother drops his edited files here, sees each one's Facebook problems,
        // and the draft posts they went into.
        listTab(KEY, 'post', 'البوست', 'IconSpeakerphone', 140, [
          {
            universalIdentifier: uid(`${KEY}.widget.postUpload`),
            title: 'ارفع ملفات البوست',
            type: 'FIELDS',
            gridPosition: { row: 0, column: 0, rowSpan: 1, columnSpan: 12 },
            configuration: { configurationType: 'FIELDS', viewUniversalIdentifier: LISTING_POST_UPLOAD_VIEW } as never,
          },
          relationTable(KEY, 'postMedia', LISTING_B9.media, LISTING_POST_MEDIA_VIEW, 'ملفات البوست', 1),
          relationTable(KEY, 'postDrafts', LISTING_B9.posts, LISTING_POSTS_VIEW, 'البوستات', 2),
        ]),
        listTab(KEY, 'vivia', 'فيفيا', 'IconRobot', 150, [
          fieldValue(KEY, LISTING_B9.viviaReady, 'جاهز لفيفيا', 0),
          fieldValue(KEY, LISTING_B9.viviaProgress, 'تقدم فيفيا', 1),
          fieldValue(KEY, LISTING_B9.viviaMissing, 'الناقص', 2),
          frontComponent(KEY, 'gallery', LISTING_GALLERY_FRONT_COMPONENT, 'معرض الصور', 3),
          relationTable(KEY, 'photos', LISTING_B9.media, LISTING_PHOTOS_VIEW, 'الصور', 4),
          relationTable(KEY, 'videos', LISTING_B9.media, LISTING_VIDEOS_VIEW, 'الفيديوهات', 5),
          relationTable(KEY, 'posts', LISTING_B9.posts, LISTING_POSTS_VIEW, 'البوستات', 6),
          relationTable(KEY, 'questions', LISTING_B9.questions, LISTING_QUESTIONS_VIEW, 'الأسئلة', 7),
        ]),
        // Who the listing was proposed to and what they said (#65); Add New logs one for this listing.
        canvasTab(KEY, 'proposals', 'الترشيحات', 'IconShare', 160, 'FIELD', {
          configurationType: 'FIELD',
          fieldMetadataId: LISTING_B65.proposals,
          fieldDisplayMode: 'TABLE',
          viewId: PROPOSALS_OF_LISTING_VIEW,
        }),
        // Which offices got the listing and the split agreed before it went (#73); Add New logs one.
        canvasTab(KEY, 'shares', 'المشاركات', 'IconShare2', 170, 'FIELD', {
          configurationType: 'FIELD',
          fieldMetadataId: LISTING_B73.shares,
          fieldDisplayMode: 'TABLE',
          viewId: SHARES_OF_LISTING_VIEW,
        }),
        marketingTab(KEY, 180),
      ],
    },
  ),
));
