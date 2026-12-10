import { defineIndex } from 'twenty-sdk/define';

import { POST_STAT } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// One snapshot per post and time, so a rerun of the pull adds nothing.
export default defineIndex(indexOn(POST_STAT, 'postStat.snapshot', [POST_STAT.field.post, POST_STAT.field.capturedAt], true));
