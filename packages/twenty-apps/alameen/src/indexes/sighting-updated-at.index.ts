import { defineIndex } from 'twenty-sdk/define';

import { SIGHTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// The five-minute match job reads sightings changed since its last window.
export default defineIndex(indexOn(SIGHTING, 'sighting.updatedAt', [SIGHTING.field.updatedAt]));
