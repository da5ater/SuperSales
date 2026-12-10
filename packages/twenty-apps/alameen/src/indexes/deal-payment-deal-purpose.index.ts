import { defineIndex } from 'twenty-sdk/define';

import { DEAL_PAYMENT } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// Its leading column serves a deal's own payments list too.
export default defineIndex(indexOn(DEAL_PAYMENT, 'dealPayment.dealPurpose', [DEAL_PAYMENT.field.deal, DEAL_PAYMENT.field.purpose]));
