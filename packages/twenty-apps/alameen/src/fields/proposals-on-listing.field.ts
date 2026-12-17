import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { LISTING, LISTING_B65, PROPOSAL } from 'src/ids';

export default defineField({
  ...oneToMany(LISTING_B65.proposals, 'proposals', 'اترشح لمين', 'IconShare', 'المشترين اللي العرض اترشحلهم. مثال: ترشيح أحمد', { object: PROPOSAL.object, field: PROPOSAL.field.listing }),
  objectUniversalIdentifier: LISTING.object,
});
