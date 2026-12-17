import { defineField, FieldType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { options } from 'src/fields';
import { TASK } from 'src/ids';

// What a task is for, set by the job that creates it; empty for a task a person made. The اليوم page's
// sections and the jobs find tasks by it. B6, B8 and B11 add their kinds (booked call, follow-up, viewing).
export default defineField({
  universalIdentifier: TASK.taskKind,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.task.universalIdentifier,
  type: FieldType.SELECT,
  name: 'taskKind',
  label: 'نوع المهمة',
  description: 'المهمة دي إيه، بتتحدد بالشغل لوحده وفاضية لو شخص عملها. مثال: تأكيد العرض مع المالك',
  icon: 'IconTag',
  isNullable: true,
  defaultValue: null,
  options: options(TASK.taskKind, [
    ['OWNER_CALL', 'تأكيد العرض مع المالك', 'orange'],
    ['OWNER_ESCALATION', 'تأكيد تاني مع المالك', 'red'],
    ['DUPLICATE_MEDIA', 'صورة مكررة اتشالت', 'gray'],
    ['LEAD_NUDGE', 'عميل ساكت', 'yellow'],
    ['LEAD_ESCALATION', 'عميل لسه ساكت', 'orange'],
    ['LEAD_CLOSE', 'نقفله ضاع؟', 'red'],
  ]),
});
