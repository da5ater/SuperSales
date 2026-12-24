import { v5 } from 'uuid';

export const CALCULATOR_APP_ID = '723f1765-8d4f-4f03-b568-12cbc34d2d2c';
export const CALCULATOR_FUNCTION_ID = v5(
  'logicFunction.areaPriceRollup',
  CALCULATOR_APP_ID,
);
export const CALCULATOR_ROLE_ID = v5(
  'role.areaPriceCalculator',
  CALCULATOR_APP_ID,
);
export const CALCULATOR_JOB_KEY = 'crm.areaPriceRollup';
export const CALCULATOR_JOB_ID = v5(
  'jobRun.' + CALCULATOR_JOB_KEY,
  CALCULATOR_APP_ID,
);
