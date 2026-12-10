import { defineIndex } from 'twenty-sdk/define';

import { POST } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The nightly pull's idempotency key: a post pulled twice stays one row. Hand-pasted posts have no
// externalPostId (NULL), and NULLs never collide.
export default defineIndex(indexOn(POST, 'post.externalId', [POST.field.channel, POST.field.externalPostId], true));
