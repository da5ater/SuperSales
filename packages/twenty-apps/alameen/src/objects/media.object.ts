import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, integer, manyToOne, nullable, oneToMany, options } from 'src/fields';
import { SHOTS } from 'src/media/shots';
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
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم الملف. مثال: مطبخ ١'),
    {
      universalIdentifier: F.file,
      name: 'file',
      type: FieldType.FILES,
      label: 'الملف',
      description: 'الملف نفسه صورة أو فيديو. مثال: kitchen-1.jpg',
      icon: 'IconPaperclip',
      universalSettings: { maxNumberOfValues: 1 },
    },
    {
      universalIdentifier: F.kind,
      name: 'kind',
      type: FieldType.SELECT,
      label: 'النوع',
      description: 'نوع الملف. مثال: صورة',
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
      description: 'الملف خام ولا متعدل ولا اتنشر. مثال: متعدل',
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
      description: 'اللقطة دي للإيه. مثال: المطبخ',
      icon: 'IconCamera',
      isNullable: true,
      options: options(F.shot, SHOTS),
    },
    integer(F.sortOrder, 'sortOrder', 'الترتيب', 'IconSortAscendingNumbers', 'الترتيب جوه اللقطة. مثال: ١'),
    integer(F.durationSeconds, 'durationSeconds', 'المدة بالثواني', 'IconClock', 'مدة الفيديو بالثواني. مثال: ٤٥'),
    {
      universalIdentifier: F.visibility,
      name: 'visibility',
      type: FieldType.SELECT,
      label: 'مين يشوفه',
      description: 'العام بس هو اللي فيفيا ممكن تبعته. مثال: عام',
      icon: 'IconEye',
      isNullable: false,
      defaultValue: "'INTERNAL'",
      options: options(F.visibility, [
        ['INTERNAL', 'داخلي', 'gray'],
        ['PUBLIC', 'عام', 'green'],
      ]),
    },
    nullable(F.descriptionAr, 'descriptionAr', FieldType.TEXT, 'الوصف', 'IconAlignRight', 'الوصف اللي فيفيا تقوله مع الملف. مثال: مطبخ واسع بخزائن جديدة'),
    nullable(F.checksum, 'checksum', FieldType.TEXT, 'بصمة الملف', 'IconFingerprint', 'محسوب: sha256 للملف. فاضي يعني لسه متحسبش. مثال: e3b0c44298fc1c149afb'),
    nullable(F.whatsappMediaId, 'whatsappMediaId', FieldType.TEXT, 'رقم الملف على واتساب', 'IconBrandWhatsapp', 'رقم الملف على واتساب، محسوب. مثال: 1234567890'),
    nullable(F.whatsappMediaExpiresAt, 'whatsappMediaExpiresAt', FieldType.DATE_TIME, 'رقم واتساب ينتهي يوم', 'IconCalendarX', 'رقم واتساب ينتهي يوم، محسوب. مثال: ١٥ يناير'),
    manyToOne(F.property, 'property', 'العقار', 'IconBuildingCommunity', 'العقار اللي الملف بتاعه. مثال: شقة شارع الجيش ١٢٠ م', { object: PROPERTY.object, field: PROPERTY_B9.media }),
    manyToOne(F.listing, 'listing', 'العرض', 'IconTag', 'العرض اللي الملف بتاعه. مثال: عرض شقة شارع الجيش ١٢٠ م', { object: LISTING.object, field: LISTING_B9.media }),
    oneToMany(F.sends, 'sends', 'اتبعت لمين', 'IconSend', 'الناس اللي الملف اتبعتلهم. مثال: أحمد على واتساب', { object: MEDIA_SEND.object, field: MEDIA_SEND.field.media }),
    {
      // Written by the media-file function for photos: a WebP 480 px on its long side.
      universalIdentifier: F.thumbnail,
      name: 'thumbnail',
      type: FieldType.FILES,
      label: 'صورة صغيرة',
      description: 'صورة صغيرة محسوبة من الصورة. مثال: kitchen-1-thumb.jpg',
      icon: 'IconPhotoDown',
      universalSettings: { maxNumberOfValues: 1 },
    },
    integer(F.widthPx, 'widthPx', 'العرض بالبكسل', 'IconArrowAutofitWidth', 'عرض الصورة بالبكسل، محسوب. مثال: ١٩٢٠'),
    integer(F.heightPx, 'heightPx', 'الطول بالبكسل', 'IconArrowAutofitHeight', 'طول الصورة بالبكسل، محسوب. مثال: ١٠٨٠'),
    ...arabicDefaultFields(F),
  ],
});
