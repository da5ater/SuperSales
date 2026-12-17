import {
  defineObject,
  FieldType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { arabicDefaultFields, options } from 'src/fields';
import { LISTING, MATCH, PERSON, SIGHTING, WISH } from 'src/ids';

const F = MATCH.field;

// A Wish met by a Listing or a Sighting (exactly one of the two). Only the match jobs create one, by an id
// derived from the wish and the offer (src/jobs/match.ts), so a pair matches once ever: a Match someone
// trashed is never made again. Its status is the person's from then on, except two job writes: a trashed one
// comes back as اتشالت, and a NEW one whose listing was proposed to the buyer by hand turns اتعرضت عليه (#65).
export default defineObject({
  universalIdentifier: MATCH.object,
  nameSingular: 'match',
  namePlural: 'matches',
  labelSingular: 'مطابقة',
  labelPlural: 'المطابقات',
  description: 'طلب مشتري لقى عرض أو ظهور مناسب',
  icon: 'IconArrowsJoin',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'المطابقة',
      description: 'اسم المطابقة (المشتري ← العرض). مثال: أحمد ← عرض شقة شارع الجيش ١٢٠ م',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.wish,
      name: 'wish',
      type: FieldType.RELATION,
      label: 'الطلب',
      description: 'طلب المشتري اللي لقينا له حاجة مناسبة. مثال: طلب شقة ٣ أوض في الحي الشرقي',
      icon: 'IconHeartSearch',
      relationTargetObjectMetadataUniversalIdentifier: WISH.object,
      relationTargetFieldMetadataUniversalIdentifier: WISH.field.matches,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'wishId',
      },
    },
    {
      // Copied from the wish when the match is made, so the buyer's page and اليوم can show it.
      universalIdentifier: F.buyer,
      name: 'buyer',
      type: FieldType.RELATION,
      label: 'المشتري',
      description: 'المشتري صاحب الطلب. مثال: أحمد',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON.matches,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'buyerId',
      },
    },
    {
      universalIdentifier: F.listing,
      name: 'listing',
      type: FieldType.RELATION,
      label: 'العرض',
      description: 'العرض اللي طلع مناسب للطلب. مثال: عرض شقة شارع الجيش ١٢٠ م',
      icon: 'IconTag',
      relationTargetObjectMetadataUniversalIdentifier: LISTING.object,
      relationTargetFieldMetadataUniversalIdentifier: LISTING.field.matches,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'listingId',
      },
    },
    {
      universalIdentifier: F.sighting,
      name: 'sighting',
      type: FieldType.RELATION,
      label: 'الظهور',
      description: 'الظهور (بوست أو يافطة) المناسب لو مفيش عرض عندنا. مثال: ظهور شقة شارع الجيش ٢٬٣٠٠٬٠٠٠ جنيه',
      icon: 'IconEye',
      relationTargetObjectMetadataUniversalIdentifier: SIGHTING.object,
      relationTargetFieldMetadataUniversalIdentifier: SIGHTING.field.matches,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'sightingId',
      },
    },
    {
      universalIdentifier: F.fit,
      name: 'fit',
      type: FieldType.SELECT,
      label: 'السعر',
      description: 'سعر العرض مقارنة بميزانية المشتري. مثال: في الميزانية',
      icon: 'IconScale',
      isNullable: false,
      defaultValue: "'EXACT'",
      options: options(F.fit, [
        ['EXACT', 'في الميزانية', 'green'],
        ['OVER_BUDGET', 'فوق الميزانية', 'orange'],
        ['PRICE_UNKNOWN', 'السعر مش معروف', 'gray'],
        ['OTHER_CURRENCY', 'بعملة تانية', 'red'],
      ]),
    },
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      description: 'وصلنا فين مع المشتري في المطابقة دي. مثال: اتعرضت عليه',
      icon: 'IconProgressCheck',
      isNullable: false,
      defaultValue: "'NEW'",
      options: options(F.status, [
        ['NEW', 'جديدة', 'blue'],
        ['OFFERED', 'اتعرضت عليه', 'purple'],
        ['INTERESTED', 'مهتم', 'green'],
        ['NOT_INTERESTED', 'مش مهتم', 'red'],
        ['DISMISSED', 'اتشالت', 'gray'],
      ]),
    },
    ...arabicDefaultFields(F),
  ],
});
