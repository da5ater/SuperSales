import { defineFrontComponent } from 'twenty-sdk/define';
import { useRecordId } from 'twenty-sdk/front-component';

import { MarketingBoard } from 'src/front-components/marketing.front-component';
import { uid } from 'src/ids';

const MarketingCampaign = () => {
  const campaignId = useRecordId();
  return campaignId ? <MarketingBoard key={campaignId} listingId={null} campaignId={campaignId} /> : null;
};

export default defineFrontComponent({
  universalIdentifier: uid('frontComponent.marketingCampaign'),
  name: 'marketing-campaign-front-component',
  component: MarketingCampaign,
});
