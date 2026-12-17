import { defineField } from 'twenty-sdk/define';

import { oneToMany } from 'src/fields';
import { DEAL, DEAL_B12, DEAL_VARIABLE } from 'src/ids';

export default defineField({
  ...oneToMany(DEAL_B12.variables, 'variables', 'المتغيرات', 'IconFlask', 'المتغيرات اللي كانت شغالة في الصفقة. مثال: عرض العمولة المقسطة', { object: DEAL_VARIABLE.object, field: DEAL_VARIABLE.field.deal }),
  objectUniversalIdentifier: DEAL.object,
});
