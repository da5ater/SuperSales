import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { PROPERTY, uid } from 'src/ids';
import { columns } from 'src/views/columns';

const F = PROPERTY.field;
const KEY = 'view.properties.fourProofs';

// Properties with all four proofs buyers ask for. View filters without a group are ANDed.
// Licensed counts as رخصة, خالصة التصالح or حيز عمراني; داخل الرخصة does not (Mohamed, 2026-12-06).
const filter = (fieldId: string, operand: ViewFilterOperand, value: string | string[]) => ({
  universalIdentifier: uid(`${KEY}.filter.${fieldId}`),
  fieldMetadataUniversalIdentifier: fieldId,
  operand,
  value,
});

export default defineView({
  universalIdentifier: uid(KEY),
  name: 'الضمانات الأربعة',
  objectUniversalIdentifier: PROPERTY.object,
  type: ViewType.TABLE,
  icon: 'IconShieldCheck',
  position: 1,
  fields: columns(KEY, [
    F.name,
    F.area,
    F.finishing,
    F.licenceStatus,
    F.hasElectricityMeter,
    F.hasWaterMeter,
    F.hasGasMeter,
    F.lift,
    F.readyToMoveIn,
  ]),
  filters: [
    filter(F.licenceStatus, ViewFilterOperand.IS, ['LICENSED', 'RECONCILED', 'URBAN_BOUNDARY']),
    filter(F.hasElectricityMeter, ViewFilterOperand.IS, 'true'),
    filter(F.hasWaterMeter, ViewFilterOperand.IS, 'true'),
    filter(F.hasGasMeter, ViewFilterOperand.IS, 'true'),
    filter(F.lift, ViewFilterOperand.IS, ['WORKS']),
    filter(F.readyToMoveIn, ViewFilterOperand.IS, 'true'),
  ],
});
