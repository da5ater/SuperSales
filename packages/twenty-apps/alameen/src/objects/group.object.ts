import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable, oneToMany, options } from 'src/fields';
import { GROUP, GROUP_POST } from 'src/ids';

const F = GROUP.field;

// A Facebook group we read (B15, #77). Made by the first post that comes in from it; its id comes from its link,
// so the same group is one row however often posts arrive. watched and replyMode are Mohamed's.
export default defineObject({
  universalIdentifier: GROUP.object,
  nameSingular: 'group',
  namePlural: 'groups',
  labelSingular: 'جروب',
  labelPlural: 'الجروبات',
  description: 'جروب فيسبوك بنقرا بوستاته',
  icon: 'IconUsersGroup',
  isSearchable: true,
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    nullable(F.name, 'name', FieldType.TEXT, 'الاسم', 'IconAbc'),
    {
      universalIdentifier: F.url,
      name: 'url',
      type: FieldType.LINKS,
      label: 'الرابط',
      icon: 'IconLink',
      isNullable: true,
    },
    {
      universalIdentifier: F.watched,
      name: 'watched',
      type: FieldType.BOOLEAN,
      label: 'بنتابعه',
      description: 'لو اتشال، اللي هيقرا الجروبات بعد كده مش هيقرا بوستاته',
      icon: 'IconEye',
      isNullable: false,
      defaultValue: true,
    },
    {
      // Nothing computes it yet: a later slice scores each group by the requests it brings.
      universalIdentifier: F.weeklyScore,
      name: 'weeklyScore',
      type: FieldType.NUMBER,
      label: 'نقط الأسبوع',
      icon: 'IconChartBar',
      isNullable: true,
      defaultValue: null,
      universalSettings: { dataType: NumberDataType.INT, decimals: 0 },
    },
    {
      // #100: replies go to the poster's messages by default; SKIP leaves the group's requests unanswered.
      universalIdentifier: F.replyMode,
      name: 'replyMode',
      type: FieldType.SELECT,
      label: 'نرد إزاي',
      icon: 'IconMessageReply',
      isNullable: false,
      defaultValue: "'DM_ONLY'",
      options: options(F.replyMode, [
        ['PUBLIC_OK', 'رد علني', 'green'],
        ['DM_ONLY', 'رسايل بس', 'blue'],
        ['SKIP', 'متردش', 'gray'],
      ]),
    },
    oneToMany(F.posts, 'posts', 'البوستات', 'IconMessages', { object: GROUP_POST.object, field: GROUP_POST.field.group }),
    ...arabicDefaultFields(F),
  ],
});
