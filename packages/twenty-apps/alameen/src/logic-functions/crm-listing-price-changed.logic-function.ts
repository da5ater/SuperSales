import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { listingPriceChanged, type ListingRecord } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<ListingRecord>>) => ({
  emitted: await emit(createApi(), listingPriceChanged(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmListingPriceChanged,
  name: 'crm-listing-price-changed',
  description: 'Event crm.listing.price_changed when the asking price of a listing changes',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['listing.price_changed']),
});
