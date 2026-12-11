import { type DatabaseEventPayload, defineLogicFunction, type ObjectRecordCreateEvent } from 'twenty-sdk/define';

import { triggerSettings } from 'src/command-center/contract';
import { listingCreated, type ListingRecord } from 'src/command-center/crm/events';
import { emit } from 'src/command-center/emit';
import { crm } from 'src/command-center/modules/crm.module';
import { LOGIC_FUNCTION } from 'src/ids';
import { createApi } from 'src/jobs/api';

const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<ListingRecord>>) => ({
  emitted: await emit(createApi(), listingCreated(event)),
});

export default defineLogicFunction({
  universalIdentifier: LOGIC_FUNCTION.crmListingCreated,
  name: 'crm-listing-created',
  description: 'Event crm.listing.created for each new listing',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: triggerSettings(crm.events['listing.created']),
});
