import { defineApplication } from 'twenty-sdk/define';

import { APPLICATION_UNIVERSAL_IDENTIFIER, uid } from 'src/ids';

export default defineApplication({
  universalIdentifier: APPLICATION_UNIVERSAL_IDENTIFIER,
  displayName: 'عقارات الأمين',
  description: 'سوق عقارات دسوق: العقارات والظهورات والعروض والمناطق',
  applicationVariables: {
    // Read by listing-freshness. Set per workspace in Settings; an upgrade keeps the value set there.
    CALL_ASSIGNEE_EMAIL: {
      universalIdentifier: uid('applicationVariable.callAssigneeEmail'),
      description: 'إيميل الشخص اللي بتروحله مهام الاتصال. فاضي: لو فيه عضو واحد بس بتروحله، غير كده من غير مسؤول',
      isSecret: false,
      value: '',
    },
    // Read by lead-lifecycle: who gets the lead reminders (owner calls stay with CALL_ASSIGNEE_EMAIL).
    LEAD_ASSIGNEE_EMAIL: {
      universalIdentifier: uid('applicationVariable.leadAssigneeEmail'),
      description: 'إيميل الشخص اللي بتروحله تذكيرات العملاء. فاضي: لو فيه عضو واحد بس بتروحله، غير كده من غير مسؤول',
      isSecret: false,
      value: '',
    },
  },
});
