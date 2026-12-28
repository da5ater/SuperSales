import { defineApplication } from 'twenty-sdk/define';

import { APPLICATION_UNIVERSAL_IDENTIFIER, uid } from 'src/ids';

export default defineApplication({
  universalIdentifier: APPLICATION_UNIVERSAL_IDENTIFIER,
  displayName: 'عقارات الأمين',
  description: 'سوق عقارات دسوق: العقارات والظهورات والعروض والمناطق',
  applicationVariables: {
    RELEASE_TEST_SINK: {
      universalIdentifier: uid('applicationVariable.releaseTestSink'),
      description: 'محاكاة إلغاء النشر لحساب الاختبار فقط. سيبه فاضي في الاستخدام العادي',
      isSecret: false,
      value: '',
    },
    MEDIA_APPROVAL_KEY: {
      universalIdentifier: uid('applicationVariable.mediaApprovalKey'),
      description: 'مفتاح سري لتأكيد اعتماد ملفات المونتاج. استخدم ٣٢ بايت عشوائية بترميز سداسي عشري',
      isSecret: true,
    },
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
    // Read by nurture (#68): an owner or past client joins تواصل شهري this many days after the last contact.
    NURTURE_DAYS: {
      universalIdentifier: uid('applicationVariable.nurtureDays'),
      description: 'بعد كام يوم من آخر تواصل المالك أو العميل القديم يظهر في تواصل شهري. فاضي أو غلط: 30',
      isSecret: false,
      value: '30',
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
    FB_COMMENTS_APP_ID: {
      universalIdentifier: uid('applicationVariable.fbCommentsAppId'),
      description: 'رقم تطبيق فيسبوك لاستقبال تعليقات الصفحة',
      isSecret: false,
      value: '',
    },
    FB_COMMENTS_REDIRECT_URI: {
      universalIdentifier: uid('applicationVariable.fbCommentsRedirectUri'),
      description: 'رابط رجوع فيسبوك لمساحة العمل، بينتهي بـ /s/facebook-return ولازم يطابق إعدادات تطبيق فيسبوك',
      isSecret: false,
      value: '',
    },
    FB_COMMENTS_APP_SECRET: {
      universalIdentifier: uid('applicationVariable.fbCommentsAppSecret'),
      description: 'سر تطبيق فيسبوك لتسجيل الدخول والتحقق من توقيع إشعارات التعليقات',
      isSecret: true,
    },
    FB_COMMENTS_VERIFY_TOKEN: {
      universalIdentifier: uid('applicationVariable.fbCommentsVerifyToken'),
      description: 'رمز التحقق اللي بتختاره لرابط استقبال تعليقات الصفحة في إعدادات فيسبوك',
      isSecret: true,
    },
    FB_COMMENTS_USER_TOKEN: {
      universalIdentifier: uid('applicationVariable.fbCommentsUserToken'),
      description: 'توكن مستخدم فيسبوك لإدارة اشتراك الصفحة في التعليقات، منفصل عن توكن النشر',
      isSecret: true,
    },
    // Only for testing against a stand-in server; empty means Facebook itself.
    TEST_CONNECTION_ORIGIN: { universalIdentifier: uid('applicationVariable.testConnectionOrigin'), description: 'للتجربة المحلية فقط، نفس عنوان بديل فيسبوك', isSecret: false, value: '' },
    VIVIA_TEST_SESSION: { universalIdentifier: uid('applicationVariable.viviaTestSession'), description: 'جلسة فيفيا التجريبية من غير كلمة سر', isSecret: true },
    FB_GRAPH_URL: {
      universalIdentifier: uid('applicationVariable.fbGraphUrl'),
      description: 'سيبه فاضي. للتجربة بس: عنوان سيرفر بديل لفيسبوك',
      isSecret: false,
      value: '',
    },
    // B15 (#77): the AI provider that sorts group posts, any gateway speaking OpenAI's chat completions. With
    // any of the three empty, the local rules sort instead (src/groups/llm.ts).
    AI_BASE_URL: {
      universalIdentifier: uid('applicationVariable.aiBaseUrl'),
      description: 'عنوان خدمة الذكاء الاصطناعي اللي بتفرز بوستات الجروبات (بتاعة OpenAI أو زيها)، مثلا https://.../v1. فاضي: القواعد المحلية بتفرز',
      isSecret: false,
      value: '',
    },
    AI_API_KEY: {
      universalIdentifier: uid('applicationVariable.aiApiKey'),
      description: 'مفتاح خدمة الذكاء الاصطناعي. فاضي: القواعد المحلية بتفرز',
      isSecret: true,
    },
    AI_MODEL: {
      universalIdentifier: uid('applicationVariable.aiModel'),
      description: 'اسم الموديل اللي بيفرز البوستات. فاضي: القواعد المحلية بتفرز',
      isSecret: false,
      value: '',
    },
    // The number in the wa.me link of every drafted reply to a group request.
    WHATSAPP_NUMBER: {
      universalIdentifier: uid('applicationVariable.whatsappNumber'),
      description: 'رقم الواتساب اللي بيتحط في الرد على طلبات الجروبات، مثلا 01xxxxxxxxx. فاضي: الرد من غير لينك',
      isSecret: false,
      value: '',
    },
    // B18 (#90): the realtor line, a WhatsApp Cloud API number our realtors ask the CRM through.
    WA_REALTOR_PHONE_NUMBER_ID: {
      universalIdentifier: uid('applicationVariable.waRealtorPhoneNumberId'),
      description: 'Phone number ID بتاع رقم خط الوسطاء من WhatsApp Manager. فاضي: الخط مقفول',
      isSecret: false,
      value: '',
    },
    WA_ACCESS_TOKEN: {
      universalIdentifier: uid('applicationVariable.waAccessToken'),
      description: 'توكن WhatsApp Cloud API (System user token بصلاحية whatsapp_business_messaging)',
      isSecret: true,
    },
    WA_APP_SECRET: {
      universalIdentifier: uid('applicationVariable.waAppSecret'),
      description: 'App secret بتاع تطبيق Meta، بيتأكد بيه إن الرسالة جاية من واتساب. فاضي: مفيش رسالة بتتقبل',
      isSecret: true,
    },
    WA_VERIFY_TOKEN: {
      universalIdentifier: uid('applicationVariable.waVerifyToken'),
      description: 'Verify token: أي كلمة سر بتكتبها هنا وفي إعدادات الـ Webhook في Meta',
      isSecret: true,
    },
    // Only for testing against a stand-in server; empty means graph.facebook.com.
    WA_GRAPH_URL: {
      universalIdentifier: uid('applicationVariable.waGraphUrl'),
      description: 'سيبه فاضي. للتجربة بس: عنوان سيرفر بديل لواتساب',
      isSecret: false,
      value: '',
    },
    // B18 slice 4: voice notes on the realtor line go to a speech-to-text service that speaks OpenAI's
    // /audio/transcriptions (OpenAI's Whisper, Groq). With any of the three empty, the line asks for text instead.
    VOICE_BASE_URL: {
      universalIdentifier: uid('applicationVariable.voiceBaseUrl'),
      description: 'عنوان خدمة تحويل الصوت لكلام للرسايل الصوتية على خط الوسطاء، مثلا https://api.openai.com/v1 أو https://api.groq.com/openai/v1. فاضي: الخط بيطلب الكلام مكتوب',
      isSecret: false,
      value: '',
    },
    VOICE_API_KEY: {
      universalIdentifier: uid('applicationVariable.voiceApiKey'),
      description: 'مفتاح خدمة تحويل الصوت لكلام. فاضي: الخط بيطلب الكلام مكتوب',
      isSecret: true,
    },
    VOICE_MODEL: {
      universalIdentifier: uid('applicationVariable.voiceModel'),
      description: 'اسم موديل تحويل الصوت لكلام، مثلا whisper-1 أو whisper-large-v3. فاضي: الخط بيطلب الكلام مكتوب',
      isSecret: false,
      value: '',
    },
    MONTHLY_TARGET: {
      universalIdentifier: uid('applicationVariable.monthlyTarget'),
      description: 'هدف الشهر بالجنيه أو بالصفقات، مثلا 60000 أو deals:2. سيبه فاضي من غير هدف. مثال بالافتراضات: 60000;30000;10;30;20;20 (عمولة الصفقة بالجنيه، نسب الإغلاق والحضور والتأهيل وهامش المحاولات بالمية).',
      isSecret: false,
      value: '',
    },
    // The links in the realtor line's answers: the workspace's address, e.g. https://crm.example.com. Empty: no links.
    APP_URL: {
      universalIdentifier: uid('applicationVariable.appUrl'),
      description: 'عنوان السيستم اللي بيتفتح منه، مثلا https://crm.example.com. فاضي: الردود من غير لينكات',
      isSecret: false,
      value: '',
    },
  },
});
