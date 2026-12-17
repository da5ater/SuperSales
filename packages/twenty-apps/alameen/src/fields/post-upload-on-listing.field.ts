import { defineField, FieldType } from 'twenty-sdk/define';

import { LISTING, LISTING_B99 } from 'src/ids';

// Where the brother drops his edited photos and videos for a post (#99). The post-upload function turns each
// file into a Media on this listing and takes it out of here, so the field is empty again a few seconds later.
export const MAX_POST_UPLOAD_FILES = 20;

export default defineField({
  universalIdentifier: LISTING_B99.postUpload,
  objectUniversalIdentifier: LISTING.object,
  type: FieldType.FILES,
  name: 'postUpload',
  label: 'ارفع ملفات البوست',
  description: 'الصور والفيديوهات المتعدلة: بتتحول لوسائط على العرض وبوست جاهز على اليوم. مثال: kitchen-1.jpg',
  icon: 'IconUpload',
  universalSettings: { maxNumberOfValues: MAX_POST_UPLOAD_FILES },
});
