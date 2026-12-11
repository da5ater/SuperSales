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
    // The post helper (#99) publishes to this Facebook Page. Empty: publishing answers that the page is not
    // connected and the post stays a draft.
    FB_PAGE_ID: {
      universalIdentifier: uid('applicationVariable.fbPageId'),
      description: 'رقم صفحة فيسبوك اللي البوستات بتتنشر عليها',
      isSecret: false,
      value: '',
    },
    FB_PAGE_TOKEN: {
      universalIdentifier: uid('applicationVariable.fbPageToken'),
      description: 'Page access token للصفحة، بصلاحية pages_manage_posts و pages_read_engagement',
      isSecret: true,
    },
    // Only for testing against a stand-in server; empty means Facebook itself.
    FB_GRAPH_URL: {
      universalIdentifier: uid('applicationVariable.fbGraphUrl'),
      description: 'سيبه فاضي. للتجربة بس: عنوان سيرفر بديل لفيسبوك',
      isSecret: false,
      value: '',
    },
  },
});
