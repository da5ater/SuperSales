import { defineIndex } from 'twenty-sdk/define';

import { PROPERTY } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(PROPERTY, 'property.sizeM2', [PROPERTY.field.sizeM2]));
