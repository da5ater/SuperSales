import { v5 } from 'uuid';

export const ALAMEEN_APP_ID = '723f1765-8d4f-4f03-b568-12cbc34d2d2c';

export const MONEY_FUNCTION_IDS = new Set(
  ['commission', 'partnerBalance', 'referral', 'dealMoney'].map((name) =>
    v5('logicFunction.' + name, ALAMEEN_APP_ID),
  ),
);
