import { defineObject, FieldType } from 'twenty-sdk/define';

import { arabicDefaultFields, integer, nullable, options } from 'src/fields';
import { JOB_RUN } from 'src/ids';

const F = JOB_RUN.field;

// The latest run of one background job (one per record for a per-record trigger): what شغال دلوقتي on اليوم shows
// and where its stop button writes. The id comes from the job, so a new run overwrites the row: a nightly job has
// one row, a per-record job one per record it ran on. Written only by src/running; not in the menu. Its updatedAt
// moves on every beat: nothing reads it as a change.
export default defineObject({
  universalIdentifier: JOB_RUN.object,
  nameSingular: 'jobRun',
  namePlural: 'jobRuns',
  labelSingular: 'تشغيلة',
  labelPlural: 'التشغيلات',
  description: 'آخر تشغيلة لكل شغلانة في الخلفية',
  icon: 'IconPlayerPlay',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    // The job's Arabic label.
    nullable(F.name, 'name', FieldType.TEXT, 'الشغلانة', 'IconAbc', 'اسم الشغلانة اللي في الخلفية. مثال: أسعار المناطق'),
    nullable(F.module, 'module', FieldType.TEXT, 'القسم', 'IconBox', 'القسم اللي الشغلانة تبعه، بيتكتب لوحده. مثال: crm'),
    // `module.jobKey` in the module contract (src/command-center/contract.ts).
    nullable(F.jobKey, 'jobKey', FieldType.TEXT, 'مفتاح الشغلانة', 'IconKey', 'مفتاح الشغلانة (القسم.الشغلانة)، بيتكتب لوحده. مثال: crm.areaPriceRollup'),
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
      description: 'الشغلانة شغالة ولا خلصت. مثال: خلص',
      icon: 'IconProgress',
      isNullable: false,
      defaultValue: "'RUNNING'",
      options: options(F.status, [
        ['RUNNING', 'شغال', 'blue'],
        ['DONE', 'خلص', 'green'],
        ['FAILED', 'وقع', 'red'],
        ['STOPPED', 'اتوقف', 'gray'],
      ]),
    },
    nullable(F.step, 'step', FieldType.TEXT, 'بيعمل إيه', 'IconListDetails', 'الشغلانة بتعمل إيه دلوقتي. مثال: بتحسب منطقة الحي الشرقي'),
    integer(F.progress, 'progress', 'خلص كام في المية', 'IconPercentage', 'خلصت كام في المية. مثال: ٦٠'),
    nullable(F.startedAt, 'startedAt', FieldType.DATE_TIME, 'بدأ امتى', 'IconPlayerPlay', 'الشغلانة بدأت امتى. مثال: ١٥ ديسمبر ٢:٠٠ ص'),
    nullable(F.heartbeatAt, 'heartbeatAt', FieldType.DATE_TIME, 'آخر نبضة', 'IconHeartbeat', 'آخر مرة الشغلانة قالت إنها لسه شغالة. مثال: ١٥ ديسمبر ٢:٠٥ ص'),
    nullable(F.lastSuccessAt, 'lastSuccessAt', FieldType.DATE_TIME, 'آخر نجاح', 'IconCircleCheck', 'آخر مرة الشغلانة خلصت بنجاح حتى لو التشغيل الحالي فشل. مثال: ١٥ ديسمبر ٢:١٠ ص'),
    nullable(F.finishedAt, 'finishedAt', FieldType.DATE_TIME, 'خلص امتى', 'IconFlag', 'الشغلانة خلصت امتى. مثال: ١٥ ديسمبر ٢:١٠ ص'),
    nullable(F.stopRequestedAt, 'stopRequestedAt', FieldType.DATE_TIME, 'اتطلب يقف امتى', 'IconPlayerStop', 'اتطلب منها توقف امتى. مثال: ١٥ ديسمبر ٢:٠٧ ص'),
    nullable(F.stopRequestedBy, 'stopRequestedBy', FieldType.TEXT, 'مين طلب يقف', 'IconUser', 'مين طلب إيقافها. مثال: محمد'),
    nullable(F.error, 'error', FieldType.TEXT, 'الغلط', 'IconAlertTriangle', 'رسالة الغلط لو الشغلانة وقعت. مثال: انقطع الاتصال بفيسبوك'),
    // Which run holds the row now: every write of a run and every stop is guarded on it. Not startedAt: Twenty 2.9
    // turns a DATE_TIME eq filter into a range whose table alias is wrong on an app object (missing FROM-clause).
    {
      universalIdentifier: F.runId,
      name: 'runId',
      type: FieldType.UUID,
      label: 'رقم التشغيلة',
      description: 'رقم التشغيلة، بيتسجل لوحده. مثال: 9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      icon: 'IconId',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
