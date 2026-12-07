import { definePageLayout, PageLayoutTabLayoutMode } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { PRICE_HISTORY_VIEW } from 'src/views/price-history.view';

const KEY = 'pageLayout.property';

// A tab holding one widget of `type` that fills the canvas.
const tab = (name: string, title: string, icon: string, position: number, type: string) => ({
  universalIdentifier: uid(`${KEY}.tab.${name}`),
  title,
  icon,
  position,
  layoutMode: PageLayoutTabLayoutMode.CANVAS,
  widgets: [
    {
      universalIdentifier: uid(`${KEY}.widget.${name}`),
      title,
      type,
      gridPosition: { row: 0, column: 0, rowSpan: 6, columnSpan: 12 },
      configuration: { configurationType: type } as never,
    },
  ],
});

// Twenty's default record page (fields, timeline, tasks, notes, files) in Arabic, plus a
// سجل الأسعار tab: the Property's sightings as a table, newest first, with price and source.
export default definePageLayout({
  universalIdentifier: uid(KEY),
  name: 'صفحة العقار',
  type: 'RECORD_PAGE',
  objectUniversalIdentifier: PROPERTY.object,
  tabs: [
    {
      universalIdentifier: uid(`${KEY}.tab.home`),
      title: 'الرئيسية',
      icon: 'IconHome',
      position: 100,
      layoutMode: PageLayoutTabLayoutMode.VERTICAL_LIST,
      widgets: [
        {
          universalIdentifier: uid(`${KEY}.widget.fields`),
          title: 'البيانات',
          type: 'FIELDS',
          configuration: { configurationType: 'FIELDS' },
        },
      ],
    },
    {
      universalIdentifier: uid(`${KEY}.tab.priceHistory`),
      title: 'سجل الأسعار',
      icon: 'IconChartLine',
      position: 150,
      layoutMode: PageLayoutTabLayoutMode.CANVAS,
      widgets: [
        {
          universalIdentifier: uid(`${KEY}.widget.priceHistory`),
          title: 'سجل الأسعار',
          type: 'FIELD',
          gridPosition: { row: 0, column: 0, rowSpan: 12, columnSpan: 12 },
          // A relation shown as a table through a view. This fork's server and front support it;
          // the npm twenty-sdk 2.9.0 types predate fieldDisplayMode 'TABLE' and viewId.
          configuration: {
            configurationType: 'FIELD',
            fieldMetadataId: PROPERTY.field.sightings,
            fieldDisplayMode: 'TABLE',
            viewId: PRICE_HISTORY_VIEW,
          } as never,
        },
      ],
    },
    tab('timeline', 'النشاط', 'IconTimelineEvent', 200, 'TIMELINE'),
    tab('tasks', 'المهام', 'IconCheckbox', 300, 'TASKS'),
    tab('notes', 'الملاحظات', 'IconNotes', 400, 'NOTES'),
    tab('files', 'الملفات', 'IconPaperclip', 500, 'FILES'),
  ],
});
