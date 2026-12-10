import { defineIndex } from 'twenty-sdk/define';

import { POST } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// A lead's first message is matched to its post by the keyword.
export default defineIndex(indexOn(POST, 'post.ctaKeyword', [POST.field.ctaKeyword]));
