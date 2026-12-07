import { definePageLayout } from 'twenty-sdk/define';

import { PROPERTY } from 'src/ids';
import { canvasTab, recordPage } from 'src/page-layouts/record-page';
import { PRICE_HISTORY_VIEW } from 'src/views/price-history.view';
import { PROPERTY_FIELDS_VIEW } from 'src/views/property-fields.view';

const KEY = 'pageLayout.property';

// The سجل الأسعار tab: the Property's sightings as a table (a FIELD widget in TABLE mode over the
// price history view), newest first, with price, unit and source.
export default definePageLayout(
  recordPage(
    KEY,
    'صفحة العقار',
    PROPERTY.object,
    [
      [PROPERTY.field.area, 'المنطقة'],
      [PROPERTY.field.listings, 'عروضنا'],
    ],
    {
      fieldsViewId: PROPERTY_FIELDS_VIEW,
      extraTabs: [
        canvasTab(KEY, 'priceHistory', 'سجل الأسعار', 'IconChartLine', 150, 'FIELD', {
          configurationType: 'FIELD',
          fieldMetadataId: PROPERTY.field.sightings,
          fieldDisplayMode: 'TABLE',
          viewId: PRICE_HISTORY_VIEW,
        }),
      ],
    },
  ),
);
