import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { DEAL, DEAL_PAYMENT, MONTHLY_TARGET_FRONT_COMPONENT, REPORTS, uid } from 'src/ids';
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

// الفلوس (B11, #50): the commission we expect against what came in, per side, and what is still owed. Only
// Twenty's chart widgets, on a standalone page in the menu, so it ships with the app and needs no setup; the
// الهدف الشهري widget at the bottom divides, so it is a front component over /s/monthly-target; its شهر بشهر table
// sets each month's expected commission against what came in, which no chart can (two sums from two objects).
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
        total('uncollected', 'العمولة الباقية', DEAL.field.commissionUncollected, 0, 0),
        total('buyerExpected', 'المتوقع من المشترين', DEAL.field.buyerExpected, 3, 0),
        total('buyerCollected', 'اتحصّل من المشترين', DEAL.field.buyerCollected, 6, 0),
        total('deposit', 'العربون', DEAL.field.depositAmount, 9, 0),
        total('partnerShare', 'نصيب المكاتب الشريكة', DEAL.field.partnerShareAmount, 0, 2),
        total('sellerExpected', 'المتوقع من البايعين', DEAL.field.sellerExpected, 3, 2),
        total('sellerCollected', 'اتحصّل من البايعين', DEAL.field.sellerCollected, 6, 2),
        total('realtorShare', 'نصيب الوسطاء', DEAL.field.realtorShareAmount, 9, 2),
        chart(KEY, 'uncollectedByStage', 'العمولة الباقية حسب المرحلة', DEAL.object, { row: 4, column: 0, rowSpan: 6, columnSpan: 6 }, {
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
        countPie(KEY, 'dealsByCollection', 'الصفقات حسب التحصيل', DEAL.object, DEAL.field.commissionCollection, { row: 4, column: 6, rowSpan: 6, columnSpan: 6 }, LIVE_DEALS),
        chart(KEY, 'paidPerMonth', 'الفلوس اللي دخلت كل شهر', DEAL_PAYMENT.object, { row: 10, column: 0, rowSpan: 6, columnSpan: 12 }, {
          configurationType: 'LINE_CHART',
          aggregateFieldMetadataUniversalIdentifier: DEAL_PAYMENT.field.amount,
          aggregateOperation: 'SUM',
          primaryAxisGroupByFieldMetadataUniversalIdentifier: DEAL_PAYMENT.field.paidAt,
          primaryAxisDateGranularity: 'MONTH',
          primaryAxisOrderBy: 'FIELD_ASC',
          // A month with no payment shows as 0 rather than being skipped.
          omitNullValues: false,
          color: 'green',
          filter: selectFilter(DEAL_PAYMENT.field.purpose, 'IS', ['BUYER_COMMISSION', 'SELLER_COMMISSION']),
        }),
        {
          universalIdentifier: uid(`${KEY}.widget.monthlyTarget`),
          title: 'الهدف الشهري',
          type: 'FRONT_COMPONENT',
          gridPosition: { row: 16, column: 0, rowSpan: 16, columnSpan: 12 },
          configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier: MONTHLY_TARGET_FRONT_COMPONENT } as never,
        },
      ],
    },
  ],
});
