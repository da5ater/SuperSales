import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { AREA, idField, LISTING, MARKET, SIGHTING, uid } from 'src/ids';

const KEY = 'pageLayout.market';

type Chart = { configurationType: string; [setting: string]: unknown };

// One chart widget over one object at a place on the 12-column grid. Chart settings name fields by
// universal id (aggregateFieldMetadataUniversalIdentifier and the like); the server resolves them per workspace.
const chart = (
  name: string,
  title: string,
  objectUniversalIdentifier: string,
  gridPosition: { row: number; column: number; rowSpan: number; columnSpan: number },
  configuration: Chart,
) => ({
  universalIdentifier: uid(`${KEY}.widget.${name}`),
  title,
  type: 'GRAPH',
  objectUniversalIdentifier,
  gridPosition,
  configuration: { timezone: 'Africa/Cairo', firstDayOfTheWeek: 6, ...configuration } as never,
});

// A count of listings in one status.
const listingCount = (name: string, title: string, status: string, column: number) =>
  chart(name, title, LISTING.object, { row: 0, column, rowSpan: 2, columnSpan: 4 }, {
    configurationType: 'AGGREGATE_CHART',
    aggregateFieldMetadataUniversalIdentifier: idField(LISTING.object),
    aggregateOperation: 'COUNT',
    filter: {
      recordFilters: [
        {
          fieldMetadataUniversalIdentifier: LISTING.field.status,
          operand: 'IS',
          type: 'SELECT',
          value: JSON.stringify([status]),
        },
      ],
    },
  });

// السوق (B16, #81): the market from our own records, built only from Twenty's chart widgets. A standalone page
// in the menu like اليوم rather than a Dashboard record, so it ships with the app and needs no setup.
// "Price trend by area" waits until a sighting stores its price per m².
export default definePageLayout({
  universalIdentifier: MARKET.page,
  name: 'السوق',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: MARKET.tab,
      title: 'السوق',
      icon: 'IconChartBar',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        listingCount('available', 'عروض متاحة', 'AVAILABLE', 0),
        listingCount('unconfirmed', 'عروض محتاجة تأكيد', 'UNCONFIRMED', 4),
        chart('sightingsTotal', 'كل الظهورات', SIGHTING.object, { row: 0, column: 8, rowSpan: 2, columnSpan: 4 }, {
          configurationType: 'AGGREGATE_CHART',
          aggregateFieldMetadataUniversalIdentifier: idField(SIGHTING.object),
          aggregateOperation: 'COUNT',
        }),
        chart('pricePerM2', 'متوسط سعر المتر بالمنطقة (بيع)', AREA.object, { row: 2, column: 0, rowSpan: 6, columnSpan: 6 }, {
          configurationType: 'BAR_CHART',
          aggregateFieldMetadataUniversalIdentifier: AREA.field.medianPricePerM2,
          aggregateOperation: 'MAX',
          primaryAxisGroupByFieldMetadataUniversalIdentifier: AREA.field.name,
          primaryAxisOrderBy: 'VALUE_DESC',
          omitNullValues: true,
          layout: 'HORIZONTAL',
          displayDataLabel: true,
          color: 'blue',
        }),
        chart('sightingsPerWeek', 'ظهورات جديدة كل أسبوع', SIGHTING.object, { row: 2, column: 6, rowSpan: 6, columnSpan: 6 }, {
          configurationType: 'LINE_CHART',
          aggregateFieldMetadataUniversalIdentifier: idField(SIGHTING.object),
          aggregateOperation: 'COUNT',
          primaryAxisGroupByFieldMetadataUniversalIdentifier: SIGHTING.field.seenAt,
          primaryAxisDateGranularity: 'WEEK',
          primaryAxisOrderBy: 'FIELD_ASC',
          omitNullValues: true,
          color: 'blue',
        }),
        chart('sightingsBySource', 'الظهورات حسب المصدر', SIGHTING.object, { row: 8, column: 0, rowSpan: 6, columnSpan: 6 }, {
          configurationType: 'PIE_CHART',
          aggregateFieldMetadataUniversalIdentifier: idField(SIGHTING.object),
          aggregateOperation: 'COUNT',
          groupByFieldMetadataUniversalIdentifier: SIGHTING.field.source,
          orderBy: 'VALUE_DESC',
          displayLegend: true,
          showCenterMetric: true,
        }),
        chart('listingsByStatus', 'العروض حسب الحالة', LISTING.object, { row: 8, column: 6, rowSpan: 6, columnSpan: 6 }, {
          configurationType: 'PIE_CHART',
          aggregateFieldMetadataUniversalIdentifier: idField(LISTING.object),
          aggregateOperation: 'COUNT',
          groupByFieldMetadataUniversalIdentifier: LISTING.field.status,
          orderBy: 'VALUE_DESC',
          displayLegend: true,
          showCenterMetric: true,
        }),
      ],
    },
  ],
});
