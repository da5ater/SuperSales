import { defineIndex } from 'twenty-sdk/define';

import { SIGHTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// Ingestion is at-least-once (#42): the same post seen twice must not become two sightings.
// Hand-entered sightings have no contentHash (NULL), and NULLs never collide in a unique index.
export default defineIndex(
  indexOn(
    SIGHTING,
    'sighting.ingestKey',
    [{ field: SIGHTING.field.postUrl, subFieldName: 'primaryLinkUrl' }, SIGHTING.field.contentHash],
    true,
  ),
);
