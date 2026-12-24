import {
  CommonQueryNames,
  type CommonQueryArgs,
} from 'src/engine/api/common/types/common-query-args.type';
import {
  CALCULATOR_JOB_ID,
  CALCULATOR_JOB_KEY,
} from 'src/engine/core-modules/logic-function/logic-function-executor/area-price-calculator.constants';

const derivedFields = new Map([
  ['area', ['medianPricePerM2', 'priceAudit']],
  ['property', ['marketEstimate']],
  ['listing', ['askingGapPercent']],
]);

const runFields = new Set([
  'name',
  'module',
  'jobKey',
  'status',
  'step',
  'progress',
  'startedAt',
  'heartbeatAt',
  'finishedAt',
  'lastSuccessAt',
  'stopRequestedAt',
  'stopRequestedBy',
  'error',
  'runId',
]);

const isRunData = (data: Record<string, unknown>) =>
  Object.keys(data).every((key) => runFields.has(key)) &&
  (!('jobKey' in data) || data.jobKey === CALCULATOR_JOB_KEY) &&
  (!('module' in data) || data.module === 'crm');

export const isAreaPriceOperationAllowed = (
  object: string,
  operation: CommonQueryNames,
  args: CommonQueryArgs,
  relations: Record<string, unknown> = {},
): boolean => {
  const evidence = object === 'sighting' || object === 'deal';
  if (
    Object.keys(relations).some(
      (key) =>
        !evidence ||
        key !== 'property' ||
        Object.keys(relations[key] ?? {}).length > 0,
    )
  ) {
    return false;
  }

  const fields = derivedFields.get(object);

  if (operation === CommonQueryNames.FIND_MANY) {
    return fields !== undefined || evidence;
  }

  if (
    operation === CommonQueryNames.UPDATE_MANY &&
    fields &&
    'data' in args &&
    args.data &&
    !Array.isArray(args.data)
  ) {
    return Object.keys(args.data).every((key) => fields.includes(key));
  }

  if (object !== 'jobRun') return false;

  if (
    operation === CommonQueryNames.CREATE_MANY &&
    'data' in args &&
    Array.isArray(args.data)
  ) {
    if (args.data.length !== 1 || ('upsert' in args && args.upsert))
      return false;
    const [{ id, ...row }] = args.data;

    return (
      id === CALCULATOR_JOB_ID &&
      row.jobKey === CALCULATOR_JOB_KEY &&
      isRunData(row)
    );
  }

  if (
    !('filter' in args) ||
    args.filter?.id?.eq !== CALCULATOR_JOB_ID ||
    Object.keys(args.filter.id).length !== 1 ||
    !Object.keys(args.filter).every((key) =>
      ['id', 'runId', 'status', 'lastSuccessAt'].includes(key),
    )
  ) {
    return false;
  }

  return (
    operation === CommonQueryNames.FIND_ONE ||
    operation === CommonQueryNames.RESTORE_MANY ||
    (operation === CommonQueryNames.UPDATE_MANY &&
      'data' in args &&
      !Array.isArray(args.data) &&
      isRunData(args.data))
  );
};
