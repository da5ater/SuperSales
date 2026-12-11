import { defineView } from 'twenty-sdk/define';

import { LISTING, LISTING_B99, uid } from 'src/ids';
import { fieldsView } from 'src/views/fields';

export const LISTING_POST_UPLOAD_VIEW = uid('view.listing.postUpload');

// The upload box on the البوست tab (#99), as a one-field fields widget: a FIELD widget shows a FILES field
// but its click never opens the file picker, while a fields widget's row does.
export default defineView(fieldsView(LISTING_POST_UPLOAD_VIEW, 'رفع ملفات البوست', LISTING.object, [LISTING_B99.postUpload]));
