import { expect, it } from 'vitest';

import { VIEWING } from 'src/ids';
import today from 'src/page-layouts/today.page-layout';
import viewings, { TODAY_VIEWINGS_VIEW } from 'src/views/today-viewings.view';

it('keeps upcoming viewings above the decision queue even when there are no decisions', () => {
  const widgets = today.config.tabs![0].widgets!;
  const visits = widgets.filter((widget) => widget.objectUniversalIdentifier === VIEWING.object);
  expect(visits).toMatchObject([{
    type: 'RECORD_TABLE',
    configuration: { viewId: TODAY_VIEWINGS_VIEW },
    gridPosition: { row: 0, columnSpan: 12 },
  }]);
  const queue = widgets.find((widget) => widget.title === 'القرارات')!;
  expect(queue.gridPosition!.row).toBe(visits[0].gridPosition!.rowSpan);
});

it('shows the record link, time and buyer together before secondary details', () => {
  const first = viewings.config.fields!.filter((field) => field.isVisible).sort((a, b) => a.position - b.position).slice(0, 3);
  expect(first.map((field) => field.fieldMetadataUniversalIdentifier)).toEqual([
    VIEWING.field.name, VIEWING.field.startsAt, VIEWING.field.buyer,
  ]);
});
