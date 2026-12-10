import { generateDefaultFieldUniversalIdentifier, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { uid } from 'src/ids';

type Grid = { row: number; column: number; rowSpan: number; columnSpan: number };
type Chart = { configurationType: string; [setting: string]: unknown };

// The id field of an object; charts count records over it. Twenty's own objects (Person) keep a fixed id for it,
// ours get the one the SDK derives from the object.
export const idField = (objectUniversalIdentifier: string): string =>
  Object.values(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS).find((standard) => standard.universalIdentifier === objectUniversalIdentifier)
    ?.fields.id.universalIdentifier ??
  generateDefaultFieldUniversalIdentifier({ objectUniversalIdentifier, fieldName: 'id' });

// One chart widget over one object at a place on the 12-column grid. Chart settings name fields by
// universal id; the server resolves them per workspace.
export const chart = (
  pageKey: string,
  name: string,
  title: string,
  objectUniversalIdentifier: string,
  gridPosition: Grid,
  configuration: Chart,
) => ({
  universalIdentifier: uid(`${pageKey}.widget.${name}`),
  title,
  type: 'GRAPH',
  objectUniversalIdentifier,
  gridPosition,
  configuration: { timezone: 'Africa/Cairo', firstDayOfTheWeek: 6, ...configuration } as never,
});

// A filter on one select field: the record's value is (or is not) one of `values`.
export const selectFilter = (field: string, operand: 'IS' | 'IS_NOT', values: string[]) => ({
  recordFilters: [{ fieldMetadataUniversalIdentifier: field, operand, type: 'SELECT', value: JSON.stringify(values) }],
});

export const count = (object: string, title: string, name: string, pageKey: string, grid: Grid, filter?: ReturnType<typeof selectFilter>) =>
  chart(pageKey, name, title, object, grid, {
    configurationType: 'AGGREGATE_CHART',
    aggregateFieldMetadataUniversalIdentifier: idField(object),
    aggregateOperation: 'COUNT',
    ...(filter ? { filter } : {}),
  });

// Counts per value of one field, as a bar. A select keeps its own option order (the funnel's order: FIELD_ASC
// would sort the Arabic labels alphabetically). A relation
// is labelled by the related record's name, biggest first: Twenty cannot order a chart by a relation's id.
export const countBar = (
  pageKey: string,
  name: string,
  title: string,
  object: string,
  groupBy: string | { relation: string },
  grid: Grid,
  color: string,
) =>
  chart(pageKey, name, title, object, grid, {
    configurationType: 'BAR_CHART',
    aggregateFieldMetadataUniversalIdentifier: idField(object),
    aggregateOperation: 'COUNT',
    ...(typeof groupBy === 'string'
      ? { primaryAxisGroupByFieldMetadataUniversalIdentifier: groupBy, primaryAxisOrderBy: 'FIELD_POSITION_ASC' }
      : {
          primaryAxisGroupByFieldMetadataUniversalIdentifier: groupBy.relation,
          primaryAxisGroupBySubFieldName: 'name',
          primaryAxisOrderBy: 'VALUE_DESC',
        }),
    omitNullValues: true,
    layout: 'HORIZONTAL',
    displayDataLabel: true,
    color,
  });

export const countPie = (
  pageKey: string,
  name: string,
  title: string,
  object: string,
  groupBy: string,
  grid: Grid,
  filter?: ReturnType<typeof selectFilter>,
) =>
  chart(pageKey, name, title, object, grid, {
    configurationType: 'PIE_CHART',
    aggregateFieldMetadataUniversalIdentifier: idField(object),
    aggregateOperation: 'COUNT',
    groupByFieldMetadataUniversalIdentifier: groupBy,
    orderBy: 'VALUE_DESC',
    displayLegend: true,
    showCenterMetric: true,
    ...(filter ? { filter } : {}),
  });
