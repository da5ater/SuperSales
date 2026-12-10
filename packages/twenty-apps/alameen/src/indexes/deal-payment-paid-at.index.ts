import { defineIndex } from 'twenty-sdk/define';

import { DEAL_PAYMENT } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

export default defineIndex(indexOn(DEAL_PAYMENT, 'dealPayment.paidAt', [DEAL_PAYMENT.field.paidAt]));
