import { defineLogicFunction } from 'twenty-sdk/define';

import { BUYER_STAGES, SELLER_STAGES } from 'src/fields/person-stages';
import { CALL, LOGIC_FUNCTION, PERSON } from 'src/ids';
import { createApi } from 'src/jobs/api';
import { countsFromData, countsQuery, funnelRates } from 'src/jobs/funnel-rates';
import { STANDARD } from 'src/make-it-ours/state';
import { mayRead, readViewerAccess } from 'src/roles/viewer';

// The counts the rates divide: people (by stage) and calls (by outcome), and only the fields the filters use.
const OBJECTS = [STANDARD.person.object, CALL.object];
const FIELDS = [
  { object: STANDARD.person.object, field: PERSON.buyerStage },
  { object: STANDARD.person.object, field: PERSON.sellerStage },
  { object: CALL.object, field: CALL.field.outcome },
];

// POST /s/funnel-rates: the close rate and the rate per step for the النسب widget on القمع, `{ rates }`. Null for a
// caller whose role may not read what is counted (the route runs with the caller's role).
const handler = async () => {
  const api = createApi();
  if (!mayRead(await readViewerAccess(api), OBJECTS, FIELDS)) return { rates: null };
  const counts = countsFromData(await api.gql<Parameters<typeof countsFromData>[0]>(countsQuery(BUYER_STAGES, SELLER_STAGES)));
  return { rates: funnelRates(BUYER_STAGES, SELLER_STAGES, counts) };
};

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.funnelRates,
  name: 'funnel-rates',
  description: 'The النسب widget on القمع: close rate and the share of people who moved on from each step',
  timeoutSeconds: 30,
  handler,
  httpRouteTriggerSettings: { path: '/funnel-rates', httpMethod: 'POST', isAuthRequired: true },
});
