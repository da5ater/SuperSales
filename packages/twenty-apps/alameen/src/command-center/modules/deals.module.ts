import { defineModule, job } from 'src/command-center/contract';
import { LOGIC_FUNCTION, LOGIC_FUNCTION_B12 } from 'src/ids';

// Deals and their money (B8). No events yet (B11 adds them); the deal-money job writes each derived field
// below, one by one, so a later trigger on a deal's terms stays legal. It also fills an empty partner or realtor
// percent from the listing's agreed split or the realtor's usual share, and names unnamed listing shares (#73).
// The variable-rows job (B12) writes only whether a variable row of a deal or call is shown.
export const deals = defineModule({
  id: 'deals',
  label: 'الصفقات والفلوس',
  // A deal's events (B11) are commission money: kept off النبض until someone decides the family feed should show them.
  pulse: 'private',
  events: {},
  commands: {},
  decisions: {},
  reactions: {},
  health: { jobs: { dealMoney: { quietMinutes: 30 }, variableRows: { quietMinutes: 30 } } },
  switches: {},
  jobs: {
    dealMoney: job('حسابات فلوس الصفقات', { function: LOGIC_FUNCTION.dealMoney }),
    variableRows: job('متغيرات الصفقات والمكالمات', { function: LOGIC_FUNCTION_B12.variableRows }),
  },
  writes: [
    'dealPayment.*',
    'releasePlan.*',
    'deal.referrer',
    'deal.referralReward',
    'deal.referralRewardTerms',
    'deal.referralAgreementRevision',
    'deal.referralRewardStatus',
    'deal.referralRewardPaidAt',
    'deal.buyerPercent',
    'deal.sellerPercent',
    'deal.buyerAgreedAmount',
    'deal.sellerAgreedAmount',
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
    'deal.partnerPaidAmount',
    'deal.partnerOwedAmount',
    'deal.partnerSharePercent',
    'deal.partnerTermsHistory',
    'deal.realtorSharePercent',
    'listingShare.name',
    'dealVariable.shown',
    'callVariable.shown',
  ],
});
