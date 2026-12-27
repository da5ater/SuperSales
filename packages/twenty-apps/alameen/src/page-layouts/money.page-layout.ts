import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { COMMISSION_FRONT_COMPONENT, DEAL, MONTHLY_TARGET_FRONT_COMPONENT, REPORTS, uid } from 'src/ids';
import { chart, countPie, selectFilter } from 'src/page-layouts/charts';

const KEY = 'pageLayout.money';

// A fell-through deal collects nothing, so none of the money here counts it.
const LIVE_DEALS = selectFilter(DEAL.field.stage, 'IS_NOT', ['FELL_THROUGH']);

// A sum of one of the Deal's money fields (all EGP, written by the deal-money job).
const total = (name: string, title: string, field: string, column: number, row: number) =>
  chart(KEY, name, title, DEAL.object, { row, column, rowSpan: 2, columnSpan: 3 }, {
    configurationType: 'AGGREGATE_CHART',
    aggregateFieldMetadataUniversalIdentifier: field,
    aggregateOperation: 'SUM',
    filter: LIVE_DEALS,
  });

export default definePageLayout({
  universalIdentifier: REPORTS.money.page,
  name: 'الفلوس',
  type: 'STANDALONE_PAGE',
  tabs: [
    {
      universalIdentifier: REPORTS.money.tab,
      title: 'الفلوس',
      icon: 'IconCash',
      position: 0,
      layoutMode: PageLayoutTabLayoutMode.GRID,
      widgets: [
        {
          universalIdentifier: uid(`${KEY}.widget.commission`),
          title: 'تحصيل العمولة',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 0, column: 0, rowSpan: 16, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: COMMISSION_FRONT_COMPONENT } as never,
        },
        total('uncollected', 'العمولة الباقية', DEAL.field.commissionUncollected, 0, 16),
        total('buyerExpected', 'المتوقع من المشترين', DEAL.field.buyerExpected, 3, 16),
        total('buyerCollected', 'اتحصّل من المشترين', DEAL.field.buyerCollected, 6, 16),
        total('deposit', 'العربون', DEAL.field.depositAmount, 9, 16),
        total('partnerShare', 'نصيب المكاتب الشريكة', DEAL.field.partnerShareAmount, 0, 18),
        total('sellerExpected', 'المتوقع من البايعين', DEAL.field.sellerExpected, 3, 18),
        total('sellerCollected', 'اتحصّل من البايعين', DEAL.field.sellerCollected, 6, 18),
        total('realtorShare', 'نصيب الوسطاء', DEAL.field.realtorShareAmount, 9, 18),
        chart(KEY, 'uncollectedByStage', 'العمولة الباقية حسب المرحلة', DEAL.object, { row: 20, column: 0, rowSpan: 6, columnSpan: 6 }, {
          configurationType: 'BAR_CHART',
          aggregateFieldMetadataUniversalIdentifier: DEAL.field.commissionUncollected,
          aggregateOperation: 'SUM',
          primaryAxisGroupByFieldMetadataUniversalIdentifier: DEAL.field.stage,
          primaryAxisOrderBy: 'FIELD_POSITION_ASC',
          omitNullValues: true,
          layout: 'HORIZONTAL',
          displayDataLabel: true,
          color: 'orange',
          filter: LIVE_DEALS,
        }),
        countPie(KEY, 'dealsByCollection', 'الصفقات حسب التحصيل', DEAL.object, DEAL.field.commissionCollection, { row: 20, column: 6, rowSpan: 6, columnSpan: 6 }, LIVE_DEALS),
        {
          universalIdentifier: uid(`${KEY}.widget.monthlyTarget`),
          title: 'الهدف الشهري',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 26, column: 0, rowSpan: 22, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: MONTHLY_TARGET_FRONT_COMPONENT } as never,
        },
      ],
    },
  ],
});
