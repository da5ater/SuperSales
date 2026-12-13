import { defineIndex } from 'twenty-sdk/define';

import { GROUP } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// One row per group link: ingest finds the group by it, and a second row with the same link is refused.
export default defineIndex(indexOn(GROUP, 'group.url', [{ field: GROUP.field.url, subFieldName: 'primaryLinkUrl' }], true));
