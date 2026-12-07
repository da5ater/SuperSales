import { defineIndex } from 'twenty-sdk/define';

import { PROPERTY } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(PROPERTY, 'property.meters', [PROPERTY.field.hasElectricityMeter, PROPERTY.field.hasWaterMeter, PROPERTY.field.hasGasMeter]));
