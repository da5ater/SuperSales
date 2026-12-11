import { defineIndex } from 'twenty-sdk/define';

import { LISTING } from 'src/ids';
import { indexOn } from 'src/indexes/index-on';

// Serves both the status filter and the freshness job's "status AVAILABLE and lastConfirmedAt older
// than 30 days". Twenty's app indexes take no WHERE clause, so it cannot be partial.
export default defineIndex(
  indexOn(LISTING, 'listing.statusLastConfirmedAt', [LISTING.field.status, LISTING.field.lastConfirmedAt]),
);
