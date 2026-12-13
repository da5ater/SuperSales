import { defineIndex } from 'twenty-sdk/define';

import { GROUP_POST } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// Facebook's post id: a post the watcher sends twice stays one row (its row id comes from it too).
export default defineIndex(indexOn(GROUP_POST, 'groupPost.postId', [GROUP_POST.field.postId], true));
