import { defineView } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';
import { leadsBoard } from 'src/views/leads-board';

export const BUYER_STAGES = ['STARTED', 'QUALIFIED', 'CALL_BOOKED', 'CALL', 'FEE_AGREED', 'VIEWING', 'DEAL', 'LOST'] as const;

export default defineView(leadsBoard('view.leads.buyers', 'المشترين', 'IconUserSearch', 10, PERSON.buyerStage, BUYER_STAGES));
