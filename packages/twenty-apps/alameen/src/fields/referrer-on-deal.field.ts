import { defineField, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { manyToOne } from 'src/fields';
import { DEAL, DEAL_B67, PERSON_B67 } from 'src/ids';

// Who the deal's reward is owed to: picked by hand, usually the buyer's or the seller's جه عن طريق.
export default defineField({
  ...manyToOne(DEAL_B67.referrer, 'referrer', 'جت عن طريق', 'IconUserShare', 'اللي المكافأة له: بيتختار بإيدك، وغالبًا بيكون اللي رشّح المشتري أو البايع. مثال: محمود', {
    object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
    field: PERSON_B67.referredDeals,
  }),
  objectUniversalIdentifier: DEAL.object,
});
