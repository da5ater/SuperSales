import { PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { uid } from 'src/ids';

type Tab = {
  universalIdentifier: string;
  title: string;
  icon: string;
  position: number;
  layoutMode: PageLayoutTabLayoutMode;
  widgets: {
    universalIdentifier: string;
    title: string;
    type: string;
    gridPosition?: { row: number; column: number; rowSpan: number; columnSpan: number };
    configuration: never;
  }[];
};

// A tab holding one widget that fills the canvas.
export const canvasTab = (
  key: string,
  name: string,
  title: string,
  icon: string,
  position: number,
  type: string,
  configuration: object = { configurationType: type },
): Tab => ({
  universalIdentifier: uid(`${key}.tab.${name}`),
  title,
  icon,
  position,
  layoutMode: PageLayoutTabLayoutMode.CANVAS,
  widgets: [
    {
      universalIdentifier: uid(`${key}.widget.${name}`),
      title,
      type,
      gridPosition: { row: 0, column: 0, rowSpan: 12, columnSpan: 12 },
      // Widget configurations are checked by the server; the npm twenty-sdk 2.9.0 types lag this fork.
      configuration: configuration as never,
    },
  ],
});

// A relation field shown as a card of linked records, the way Twenty's own record pages show them.
export const relationCard = (key: string, fieldId: string, title: string, row: number) => ({
  universalIdentifier: uid(`${key}.widget.${fieldId}`),
  title,
  type: 'FIELD',
  gridPosition: { row, column: 0, rowSpan: 1, columnSpan: 12 },
  configuration: {
    configurationType: 'FIELD',
    fieldMetadataId: fieldId,
    fieldDisplayMode: 'CARD',
  } as never,
});

// One field's value on its own, by its field id.
export const fieldValue = (key: string, fieldId: string, title: string, row: number) => ({
  universalIdentifier: uid(`${key}.widget.${fieldId}`),
  title,
  type: 'FIELD',
  gridPosition: { row, column: 0, rowSpan: 1, columnSpan: 12 },
  configuration: { configurationType: 'FIELD', fieldMetadataId: fieldId, fieldDisplayMode: 'FIELD' } as never,
});

// A relation field shown as a table over a TABLE_WIDGET view (filtered to the current record). The widget id
// comes from `name`, so two tables can show one relation through different views.
export const relationTable = (key: string, name: string, fieldId: string, viewId: string, title: string, row: number) => ({
  universalIdentifier: uid(`${key}.widget.${name}`),
  title,
  type: 'FIELD',
  gridPosition: { row, column: 0, rowSpan: 1, columnSpan: 12 },
  configuration: {
    configurationType: 'FIELD',
    fieldMetadataId: fieldId,
    fieldDisplayMode: 'TABLE',
    viewId,
  } as never,
});

// A front component (a widget of our own) full width in a list tab.
export const frontComponent = (key: string, name: string, frontComponentUniversalIdentifier: string, title: string, row: number) => ({
  universalIdentifier: uid(`${key}.widget.${name}`),
  title,
  type: 'FRONT_COMPONENT',
  gridPosition: { row, column: 0, rowSpan: 1, columnSpan: 12 },
  configuration: { configurationType: 'FRONT_COMPONENT', frontComponentUniversalIdentifier } as never,
});

// A tab of widgets one under the other.
export const listTab = (key: string, name: string, title: string, icon: string, position: number, widgets: Tab['widgets']): Tab => ({
  universalIdentifier: uid(`${key}.tab.${name}`),
  title,
  icon,
  position,
  layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
  widgets,
});

// Twenty's default record page (fields, timeline, tasks, notes, files) with Arabic tab titles, a card
// per relation under the fields (Twenty's fields widget hides relations), and any extra tabs.
// Without a layout of its own an app object gets Twenty's English tab titles and no relation cards.
// With fieldsViewId the fields widget shows that FIELDS_WIDGET view's fields in its order; without it,
// every field in metadata order.
export const recordPage = (
  key: string,
  name: string,
  objectUniversalIdentifier: string,
  relations: readonly (readonly [fieldId: string, title: string])[],
  { extraTabs = [], fieldsViewId }: { extraTabs?: Tab[]; fieldsViewId?: string } = {},
) => ({
  universalIdentifier: uid(key),
  name,
  type: 'RECORD_PAGE',
  objectUniversalIdentifier,
  tabs: [
    {
      universalIdentifier: uid(`${key}.tab.home`),
      title: 'الرئيسية',
      icon: 'IconHome',
      position: 100,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: uid(`${key}.widget.fields`),
          title: 'البيانات',
          type: 'FIELDS',
          // Unlike FIELD, a FIELDS configuration names its view by viewUniversalIdentifier: the server's
          // universal-to-flat conversion drops a viewId here.
          configuration: { configurationType: 'FIELDS', viewUniversalIdentifier: fieldsViewId ?? null } as never,
        },
        ...relations.map(([fieldId, title], index) => relationCard(key, fieldId, title, index + 1)),
      ],
    },
    ...extraTabs,
    canvasTab(key, 'timeline', 'النشاط', 'IconTimelineEvent', 200, 'TIMELINE'),
    canvasTab(key, 'tasks', 'المهام', 'IconCheckbox', 300, 'TASKS'),
    canvasTab(key, 'notes', 'الملاحظات', 'IconNotes', 400, 'NOTES'),
    canvasTab(key, 'files', 'الملفات', 'IconPaperclip', 500, 'FILES'),
  ],
});
