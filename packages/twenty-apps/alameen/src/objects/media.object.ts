import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, integer, manyToOne, nullable, oneToMany, options } from 'src/fields';
import { LISTING, LISTING_B9, MEDIA, MEDIA_SEND, PROPERTY, PROPERTY_B9 } from 'src/ids';

const F = MEDIA.field;

// One file: a photo, a video, a design, a paper scan or a voice note. `kind` is what the file is and
// `stage` how far along it is, so an edited video is VIDEO + EDITED or PUBLISHED and no row can be a
// "published raw clip". The Listing's media are what Vivia may send; the Property's are the library
// (papers, raw clips, floor plan). Only a person sets visibility, and it starts INTERNAL.
export default defineObject({
  universalIdentifier: MEDIA.object,
  nameSingular: 'media',
  namePlural: 'medias',
  labelSingular: 'وسيط',
  labelPlural: 'الوسائط',
  description: 'صورة أو فيديو أو تصميم أو ورق أو رسالة صوتية',
  icon: 'IconPhoto',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    { ...nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc'), description: 'مثلاً: مطبخ ١' },
    {
      universalIdentifier: F.file,
      name: 'file',
      type: FieldType.FILES,
      label: 'الملف',
      icon: 'IconPaperclip',
      universalSettings: { maxNumberOfValues: 1 },
    },
    {
      universalIdentifier: F.kind,
      name: 'kind',
      type: FieldType.SELECT,
      label: 'النوع',
      icon: 'IconCategory',
      isNullable: false,
      defaultValue: "'PHOTO'",
      options: options(F.kind, [
        ['PHOTO', 'صورة', 'blue'],
        ['VIDEO', 'فيديو', 'purple'],
        ['DESIGN', 'تصميم', 'pink'],
        ['DOCUMENT', 'ورق', 'gray'],
        ['VOICE_NOTE', 'رسالة صوتية', 'turquoise'],
      ]),
    },
    {
      universalIdentifier: F.stage,
      name: 'stage',
      type: FieldType.SELECT,
      label: 'المرحلة',
      icon: 'IconProgress',
      isNullable: false,
      defaultValue: "'RAW'",
      options: options(F.stage, [
        ['RAW', 'خام', 'gray'],
        ['EDITED', 'متعدل', 'blue'],
        ['PUBLISHED', 'اتنشر', 'green'],
      ]),
    },
    {
      // Option order is display order: the photos table sorts by it.
      universalIdentifier: F.shot,
      name: 'shot',
      type: FieldType.SELECT,
      label: 'اللقطة',
      icon: 'IconCamera',
      isNullable: true,
      options: options(F.shot, [
        ['LIVING_ROOM', 'الريسبشن', 'blue'],
        ['BEDROOM', 'أوضة نوم', 'purple'],
        ['KITCHEN', 'المطبخ', 'orange'],
        ['BATH', 'الحمام', 'turquoise'],
        ['VIEW', 'الفيو', 'sky'],
        ['STREET', 'الشارع', 'yellow'],
        ['BUILDING', 'العمارة', 'green'],
        ['PAPERS', 'الورق', 'gray'],
      ]),
    },
    integer(F.sortOrder, 'sortOrder', 'الترتيب', 'IconSortAscendingNumbers', 'الترتيب جوه اللقطة'),
    integer(F.durationSeconds, 'durationSeconds', 'المدة بالثواني', 'IconClock'),
    {
      universalIdentifier: F.visibility,
      name: 'visibility',
      type: FieldType.SELECT,
      label: 'مين يشوفه',
      description: 'العام بس هو اللي فيفيا ممكن تبعته',
      icon: 'IconEye',
      isNullable: false,
      defaultValue: "'INTERNAL'",
      options: options(F.visibility, [
        ['INTERNAL', 'داخلي', 'gray'],
        ['PUBLIC', 'عام', 'green'],
      ]),
    },
    nullable(F.descriptionAr, 'descriptionAr', FieldType.TEXT, 'الوصف', 'IconAlignRight', 'الوصف اللي فيفيا تقوله مع الملف'),
    nullable(F.checksum, 'checksum', FieldType.TEXT, 'بصمة الملف', 'IconFingerprint', 'محسوب: sha256 للملف. فاضي يعني لسه متحسبش'),
    nullable(F.whatsappMediaId, 'whatsappMediaId', FieldType.TEXT, 'رقم الملف على واتساب', 'IconBrandWhatsapp', 'محسوب'),
    nullable(F.whatsappMediaExpiresAt, 'whatsappMediaExpiresAt', FieldType.DATE_TIME, 'رقم واتساب ينتهي يوم', 'IconCalendarX', 'محسوب'),
    manyToOne(F.property, 'property', 'العقار', 'IconBuildingCommunity', { object: PROPERTY.object, field: PROPERTY_B9.media }),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', { object: LISTING.object, field: LISTING_B9.media }),
    oneToMany(F.sends, 'sends', 'اتبعت لمين', 'IconSend', { object: MEDIA_SEND.object, field: MEDIA_SEND.field.media }),
    {
      // Written by the media-file function for photos: a WebP 480 px on its long side.
      universalIdentifier: F.thumbnail,
      name: 'thumbnail',
      type: FieldType.FILES,
      label: 'صورة صغيرة',
      description: 'محسوبة من الصورة',
      icon: 'IconPhotoDown',
      universalSettings: { maxNumberOfValues: 1 },
    },
    integer(F.widthPx, 'widthPx', 'العرض بالبكسل', 'IconArrowAutofitWidth', 'محسوب من الصورة'),
    integer(F.heightPx, 'heightPx', 'الطول بالبكسل', 'IconArrowAutofitHeight', 'محسوب من الصورة'),
    ...arabicDefaultFields(F),
  ],
});
