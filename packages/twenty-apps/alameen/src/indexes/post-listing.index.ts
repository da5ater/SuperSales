import { defineIndex } from 'twenty-sdk/define';

import { POST } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(POST, 'post.listing', [POST.field.listing]));
