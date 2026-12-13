import { definePageLayout } from 'twenty-sdk/define';

import { PROPERTY, PROPERTY_B9, PROPERTY_BUYERS_WAITING_FRONT_COMPONENT, uid } from 'src/ids';
import { canvasTab, fieldsTab, listTab, recordPage, relationTable } from 'src/page-layouts/record-page';
import { PRICE_HISTORY_VIEW } from 'src/views/price-history.view';
import { PROPERTY_FIELDS_VIEW } from 'src/views/property-fields.view';
import { PROPERTY_MEDIA_VIEW } from 'src/views/property-media.view';
import { PROPERTY_MORE_FIELDS_VIEW } from 'src/views/property-more-fields.view';
import { PROPERTY_PAPERS_FIELDS_VIEW } from 'src/views/property-papers-fields.view';
import { PROPERTY_PRICE_FIELDS_VIEW } from 'src/views/property-price-fields.view';

const KEY = 'pageLayout.property';

// The tabs follow the call (B16, #82): what the place is, its papers, its price and our listings on it, its
// photos, the prices it was seen at, then everything else under كمان. سجل الأسعار is the Property's
// sightings as a table (a FIELD widget in TABLE mode over the price history view), newest first.
export default definePageLayout(
  recordPage(KEY, 'صفحة العقار', PROPERTY.object, [[PROPERTY.field.area, 'المنطقة']], {
    fieldsViewId: PROPERTY_FIELDS_VIEW,
    homeTitle: 'العقار',
    // مستنيين ده (#66): the buyers whose open Matches wait on any listing or sighting of this property.
    homeWidgets: [
      {
        universalIdentifier: uid(`${KEY}.widget.buyersWaiting`),
        title: 'مستنيين ده',
        type: 'FRONT_COMPONENT',
        configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: PROPERTY_BUYERS_WAITING_FRONT_COMPONENT } as never,
      },
    ],
    extraTabs: [
      fieldsTab(KEY, 'papers', 'الورق', 'IconFileCertificate', 110, PROPERTY_PAPERS_FIELDS_VIEW),
      fieldsTab(KEY, 'price', 'السعر', 'IconCash', 120, PROPERTY_PRICE_FIELDS_VIEW, [[PROPERTY.field.listings, 'عروضنا']]),
      listTab(KEY, 'media', 'الصور', 'IconPhoto', 130, [relationTable(KEY, 'media', PROPERTY_B9.media, PROPERTY_MEDIA_VIEW, 'الصور والفيديو', 0)]),
      canvasTab(KEY, 'priceHistory', 'سجل الأسعار', 'IconChartLine', 150, 'FIELD', {
        configurationType: 'FIELD',
        fieldMetadataId: PROPERTY.field.sightings,
        fieldDisplayMode: 'TABLE',
        viewId: PRICE_HISTORY_VIEW,
      }),
      fieldsTab(KEY, 'more', 'كمان', 'IconDots', 160, PROPERTY_MORE_FIELDS_VIEW),
    ],
  }),
);
