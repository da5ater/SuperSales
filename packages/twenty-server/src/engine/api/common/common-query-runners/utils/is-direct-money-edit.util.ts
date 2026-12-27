import {
  CommonQueryNames,
  type CommonQueryArgs,
} from 'src/engine/api/common/types/common-query-args.type';
import {
  DEAL_PAYMENT_ID,
  RECEIPT_HISTORY_ID,
  protectedMoneyInputs,
} from 'src/engine/metadata-modules/field-metadata/utils/is-alameen-money-field.util';
import { type FlatObjectMetadata } from 'src/engine/metadata-modules/flat-object-metadata/types/flat-object-metadata.type';

type ObjectIdentity = Pick<
  FlatObjectMetadata,
  'universalIdentifier' | 'applicationId'
>;

const paymentInputs = new Set([
  'deal',
  'dealId',
  'amount',
  'purpose',
  'paidAt',
]);

export const isDirectMoneyEdit = (
  object: ObjectIdentity,
  callingApplicationId: string | undefined,
  operation: CommonQueryNames,
  args: CommonQueryArgs,
): boolean => {
  const fields = protectedMoneyInputs.get(object.universalIdentifier);

  if (
    !fields ||
    (callingApplicationId && callingApplicationId === object.applicationId)
  ) {
    return false;
  }

  if (operation === CommonQueryNames.MERGE_MANY) return true;

  if (
    !('data' in args) ||
    !args.data ||
    operation === CommonQueryNames.FIND_DUPLICATES
  ) {
    return false;
  }

  const paymentUpsert =
    object.universalIdentifier === DEAL_PAYMENT_ID &&
    'upsert' in args &&
    args.upsert;
  return [args.data]
    .flat()
    .some((row) =>
      Object.keys(row).some(
        (field) =>
          fields.has(field) || (paymentUpsert && paymentInputs.has(field)),
      ),
    );
};

export const nativePaymentCondition = (
  object: ObjectIdentity,
  callingApplicationId: string | undefined,
  data: Record<string, unknown>,
  fields: Partial<Record<string, unknown>>,
): string | undefined => {
  if (
    object.universalIdentifier !== DEAL_PAYMENT_ID ||
    callingApplicationId === object.applicationId ||
    !fields[RECEIPT_HISTORY_ID]
  ) {
    return;
  }

  if (
    Object.keys(data).some(
      (field) => field !== 'paidAt' && paymentInputs.has(field),
    )
  ) {
    return `"receiptHistory" IS NULL AND ("amountAmountMicros" IS NULL OR "purpose" IS NULL OR "dealId" IS NULL OR "purpose" NOT IN ('BUYER_COMMISSION', 'SELLER_COMMISSION'))`;
  }

  if ('paidAt' in data) return '"receiptHistory" IS NULL';
};
