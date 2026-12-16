import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, nullable } from 'src/fields';
import { OPS_SWITCH } from 'src/ids';

const F = OPS_SWITCH.field;

// One kill switch a person flipped on صحة الأقسام (a module's `switches`, src/command-center/contract.ts). The id
// comes from the switch, so there is one row per switch, made on its first flip; a switch with no row is on.
// Written only by the switch route (src/health/io.ts); the tracker reads it before every run of a covered job.
// Not in the menu.
export default defineObject({
  universalIdentifier: OPS_SWITCH.object,
  nameSingular: 'opsSwitch',
  namePlural: 'opsSwitches',
  labelSingular: 'مفتاح إيقاف',
  labelPlural: 'مفاتيح الإيقاف',
  description: 'مفتاح بيوقف شغلانات قسم لحد ما حد يرجعه',
  icon: 'IconToggleRight',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    // The switch's Arabic label.
    nullable(F.name, 'name', FieldType.TEXT, 'المفتاح', 'IconAbc'),
    nullable(F.module, 'module', FieldType.TEXT, 'القسم', 'IconBox'),
    // `module.key` in the module contract.
    nullable(F.switchKey, 'switchKey', FieldType.TEXT, 'مفتاح المفتاح', 'IconKey'),
    {
      universalIdentifier: F.off,
      name: 'off',
      type: FieldType.BOOLEAN,
      label: 'موقوف',
      icon: 'IconPlayerPause',
      isNullable: false,
      defaultValue: false,
    },
    nullable(F.changedAt, 'changedAt', FieldType.DATE_TIME, 'اتغير امتى', 'IconClock'),
    nullable(F.changedBy, 'changedBy', FieldType.TEXT, 'مين غيره', 'IconUser'),
    // Rewritten on every flip: a flip is guarded on the version the person saw. Not changedAt: Twenty 2.9 turns a
    // DATE_TIME eq filter into a range whose table alias is wrong on an app object.
    {
      universalIdentifier: F.version,
      name: 'version',
      type: FieldType.UUID,
      label: 'النسخة',
      icon: 'IconVersions',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
