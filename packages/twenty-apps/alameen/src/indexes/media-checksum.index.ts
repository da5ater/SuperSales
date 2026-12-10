import { defineIndex } from 'twenty-sdk/define';

import { MEDIA } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// One file per sha256 in a workspace (each workspace has its own schema): the race guard of the media-file
// function. It ignores deletedAt, on purpose: a trashed original keeps its checksum, so uploading the same
// bytes again restores it. NULL (not hashed yet) never collides.
export default defineIndex(indexOn(MEDIA, 'media.checksum', [MEDIA.field.checksum], true));
