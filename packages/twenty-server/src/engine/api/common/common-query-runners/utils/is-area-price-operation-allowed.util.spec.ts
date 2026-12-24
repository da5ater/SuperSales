import { CommonQueryNames as Query } from 'src/engine/api/common/types/common-query-args.type';
import {
  CALCULATOR_JOB_ID,
  CALCULATOR_JOB_KEY,
} from 'src/engine/core-modules/logic-function/logic-function-executor/area-price-calculator.constants';

import { isAreaPriceOperationAllowed as allowed } from './is-area-price-operation-allowed.util';

describe('area price calculation', () => {
  const filter = { id: { eq: CALCULATOR_JOB_ID } };
  const row = {
    id: CALCULATOR_JOB_ID,
    jobKey: CALCULATOR_JOB_KEY,
    module: 'crm',
  };

  it.each(['area', 'deal', 'property', 'sighting', 'listing'])(
    'reads %s',
    (object) => {
      expect(allowed(object, Query.FIND_MANY, {})).toBe(true);
    },
  );

  it.each([
    ['area', 'priceAudit'],
    ['area', 'medianPricePerM2'],
    ['property', 'marketEstimate'],
    ['listing', 'askingGapPercent'],
  ])('only updates %s.%s and derived values', (object, field) => {
    const data = { [field]: null };
    expect(allowed(object, Query.UPDATE_MANY, { filter, data })).toBe(true);
    expect(
      allowed(object, Query.UPDATE_MANY, {
        filter,
        data: { ...data, name: 'changed' },
      }),
    ).toBe(false);
    expect(allowed(object, Query.CREATE_MANY, { data: [data] })).toBe(false);
  });

  it.each([
    ['person', 'name'],
    ['office', 'name'],
    ['deal', 'soldPrice'],
    ['property', 'sizeM2'],
    ['listing', 'askingPrice'],
    ['sighting', 'price'],
    ['timelineActivity', 'name'],
  ])('denies changes to %s.%s', (object, field) => {
    expect(
      allowed(object, Query.UPDATE_MANY, { filter, data: { [field]: null } }),
    ).toBe(false);
  });

  it('rejects missing or batched update data', () => {
    expect(allowed('area', Query.UPDATE_MANY, { data: undefined })).toBe(false);
    expect(allowed('area', Query.UPDATE_MANY, { data: [] })).toBe(false);
  });

  it('only follows the property link used to price a sale', () => {
    expect(allowed('deal', Query.FIND_MANY, {}, { property: {} })).toBe(true);
    expect(
      allowed('deal', Query.FIND_MANY, {}, { property: { attachments: {} } }),
    ).toBe(false);
    expect(
      allowed('area', Query.FIND_MANY, {}, { timelineActivities: {} }),
    ).toBe(false);
  });

  it('limits the tracker to one fixed row, including restore on repeat', () => {
    expect(allowed('jobRun', Query.CREATE_MANY, { data: [row] })).toBe(true);
    expect(allowed('jobRun', Query.CREATE_MANY, { data: [row, row] })).toBe(
      false,
    );
    expect(
      allowed('jobRun', Query.CREATE_MANY, { data: [row], upsert: true }),
    ).toBe(false);
    expect(allowed('jobRun', Query.RESTORE_MANY, { filter })).toBe(true);
    expect(allowed('jobRun', Query.DELETE_MANY, { filter })).toBe(false);
    expect(allowed('jobRun', Query.FIND_MANY, {})).toBe(false);
    const data = { status: 'DONE' };
    expect(allowed('jobRun', Query.UPDATE_MANY, { filter, data })).toBe(true);
    expect(
      allowed('jobRun', Query.UPDATE_MANY, {
        filter,
        data: { jobKey: 'crm.other' },
      }),
    ).toBe(false);
    for (const other of [
      {},
      { id: { eq: 'other' } },
      { ...filter, or: [{}] },
    ]) {
      expect(
        allowed('jobRun', Query.UPDATE_MANY, { filter: other, data }),
      ).toBe(false);
      expect(allowed('jobRun', Query.RESTORE_MANY, { filter: other })).toBe(
        false,
      );
    }
  });
});
