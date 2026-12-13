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
    nullable(F.name, 'name', FieldType.TEXT, 'الشغلانة', 'IconAbc'),
    nullable(F.module, 'module', FieldType.TEXT, 'القسم', 'IconBox'),
    // `module.jobKey` in the module contract (src/command-center/contract.ts).
    nullable(F.jobKey, 'jobKey', FieldType.TEXT, 'مفتاح الشغلانة', 'IconKey'),
    {
      universalIdentifier: F.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'الحالة',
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
    nullable(F.step, 'step', FieldType.TEXT, 'بيعمل إيه', 'IconListDetails'),
    integer(F.progress, 'progress', 'خلص كام في المية', 'IconPercentage'),
    nullable(F.startedAt, 'startedAt', FieldType.DATE_TIME, 'بدأ امتى', 'IconPlayerPlay'),
    nullable(F.heartbeatAt, 'heartbeatAt', FieldType.DATE_TIME, 'آخر نبضة', 'IconHeartbeat'),
    nullable(F.finishedAt, 'finishedAt', FieldType.DATE_TIME, 'خلص امتى', 'IconFlag'),
    nullable(F.stopRequestedAt, 'stopRequestedAt', FieldType.DATE_TIME, 'اتطلب يقف امتى', 'IconPlayerStop'),
    nullable(F.stopRequestedBy, 'stopRequestedBy', FieldType.TEXT, 'مين طلب يقف', 'IconUser'),
    nullable(F.error, 'error', FieldType.TEXT, 'الغلط', 'IconAlertTriangle'),
    // Which run holds the row now: every write of a run and every stop is guarded on it. Not startedAt: Twenty 2.9
    // turns a DATE_TIME eq filter into a range whose table alias is wrong on an app object (missing FROM-clause).
    {
      universalIdentifier: F.runId,
      name: 'runId',
      type: FieldType.UUID,
      label: 'رقم التشغيلة',
      icon: 'IconId',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
