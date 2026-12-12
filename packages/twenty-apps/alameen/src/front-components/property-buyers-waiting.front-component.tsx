import { defineFrontComponent } from 'twenty-sdk/define';

import { BuyersWaiting } from 'src/front-components/buyers-waiting';
import { PROPERTY_BUYERS_WAITING_FRONT_COMPONENT } from 'src/ids';

const PropertyBuyersWaiting = () => <BuyersWaiting kind="property" />;

export default defineFrontComponent({
  universalIdentifier: PROPERTY_BUYERS_WAITING_FRONT_COMPONENT,
  name: 'property-buyers-waiting-front-component',
  description: 'مستنيين ده: the buyers whose open matches wait on this property',
  component: PropertyBuyersWaiting,
});
