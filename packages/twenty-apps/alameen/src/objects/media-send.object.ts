import {
  defineObject,
  FieldType,
  OnDeleteAction,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, manyToOne, nullable, options } from 'src/fields';
import { MEDIA, MEDIA_SEND, PERSON_B9 } from 'src/ids';

const F = MEDIA_SEND.field;

// One file sent to one person. Append-only, written by Vivia later; externalMessageId is the delivery
// webhook's idempotency key (unique index media-send-external-id). repliedWithin24h is written by the inbox
// piece from the messages: empty means not known yet.
export default defineObject({
  universalIdentifier: MEDIA_SEND.object,
  nameSingular: 'mediaSend',
  namePlural: 'mediaSends',
  labelSingular: 'إرسال',
  labelPlural: 'الإرسالات',
  description: 'ملف اتبعت لشخص',
  icon: 'IconSend',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc', 'اسم الإرسال، بيتكتب لوحده. مثال: صورة المطبخ ← أحمد'),
    manyToOne(F.media, 'media', 'الملف', 'IconPhoto', 'الملف اللي اتبعت. مثال: مطبخ ١', { object: MEDIA.object, field: MEDIA.field.sends }, OnDeleteAction.CASCADE),
    manyToOne(F.person, 'person', 'اتبعت لـ', 'IconUser', 'الشخص اللي الملف اتبعتله. مثال: أحمد', {
      object: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      field: PERSON_B9.mediaSends,
    }),
    {
      universalIdentifier: F.channel,
      name: 'channel',
      type: FieldType.SELECT,
      label: 'القناة',
      description: 'اتبعت على أنهي وسيلة. مثال: واتساب',
      icon: 'IconBroadcast',
      isNullable: false,
      defaultValue: "'WHATSAPP'",
      options: options(F.channel, [
        ['WHATSAPP', 'واتساب', 'green'],
        ['MESSENGER', 'ماسنجر', 'blue'],
        ['INSTAGRAM_DM', 'رسايل إنستجرام', 'pink'],
      ]),
    },
    {
      universalIdentifier: F.sentAt,
      name: 'sentAt',
      type: FieldType.DATE_TIME,
      label: 'اتبعت يوم',
      description: 'اليوم والوقت اللي الملف اتبعت فيهم. مثال: ١٥ ديسمبر ٥:٠٠ م',
      icon: 'IconCalendarEvent',
      isNullable: false,
      defaultValue: 'now',
    },
    nullable(F.externalMessageId, 'externalMessageId', FieldType.TEXT, 'رقم الرسالة', 'IconHash', 'رقم الرسالة على القناة، بيتسجل لوحده. مثال: wamid.HBgLMjAxMDk5OTkwMDAx'),
    {
      universalIdentifier: F.repliedWithin24h,
      name: 'repliedWithin24h',
      type: FieldType.BOOLEAN,
      label: 'رد في ٢٤ ساعة',
      description: 'محسوب. فاضي يعني لسه منعرفش. مثال: نعم',
      icon: 'IconMessageReply',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
