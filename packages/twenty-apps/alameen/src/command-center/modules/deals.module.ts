import { defineModule } from 'src/command-center/contract';
import { LOGIC_FUNCTION } from 'src/ids';

// Deals and their money (B8). No events yet (B11 adds them); the deal-money job writes each derived field
// below, one by one, so a later trigger on a deal's terms stays legal.
export const deals = defineModule({
  id: 'deals',
  label: 'الصفقات والفلوس',
  // A deal's events (B11) are commission money: kept off النبض until someone decides the family feed should show them.
  pulse: 'private',
  events: {},
  commands: {},
  decisions: {},
  reactions: {},
  health: { functions: [LOGIC_FUNCTION.dealMoney] },
  writes: [
    'deal.buyerExpected',
    'deal.buyerCollected',
    'deal.buyerUncollected',
    'deal.buyerCollection',
    'deal.sellerExpected',
    'deal.sellerCollected',
    'deal.sellerUncollected',
    'deal.sellerCollection',
    'deal.commissionUncollected',
    'deal.commissionCollection',
    'deal.depositAmount',
    'deal.depositAt',
    'deal.pricePerM2',
    'deal.monthsToSell',
    'deal.partnerShareAmount',
    'deal.realtorShareAmount',
  ],
});
