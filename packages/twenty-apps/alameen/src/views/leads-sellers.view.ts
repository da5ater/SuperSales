import { defineView } from 'twenty-sdk/define';

import { PERSON } from 'src/ids';
import { leadsBoard } from 'src/views/leads-board';

export const SELLER_STAGES = ['STARTED', 'QUALIFIED', 'CALL', 'SHOOT_BOOKED', 'LISTED', 'LOST'] as const;

export default defineView(leadsBoard('view.leads.sellers', 'البايعين', 'IconUserDollar', 11, PERSON.sellerStage, SELLER_STAGES));
