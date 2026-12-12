import { defineFrontComponent } from 'twenty-sdk/define';

import { BuyersWaiting } from 'src/front-components/buyers-waiting';
import { LISTING_BUYERS_WAITING_FRONT_COMPONENT } from 'src/ids';

const ListingBuyersWaiting = () => <BuyersWaiting kind="listing" />;

export default defineFrontComponent({
  universalIdentifier: LISTING_BUYERS_WAITING_FRONT_COMPONENT,
  name: 'listing-buyers-waiting-front-component',
  description: 'مستنيين ده: the buyers whose open matches wait on this listing',
  component: ListingBuyersWaiting,
});
