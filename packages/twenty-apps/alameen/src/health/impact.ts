import type { JobHealth } from 'src/health/health';

const guidance: Record<string, [string, string[]]> = {
  leadLifecycle: ['ممكن تذكيرات العملاء تكون ناقصة. راجع آخر تواصل ومواعيد المتابعة يدويًا', ['followUp.due', 'lead.nudge', 'lead.escalation', 'lead.close']],
  listingFreshness: ['تأكيدات الملاك ممكن تكون قديمة. راجع المالك قبل العرض', ['call.due', 'call.escalation']],
  listingReadiness: ['قائمة الناقص ممكن تكون قديمة. افتح العرض واختار راجع تاني', ['listing.notReady']],
  mediaFile: ['ممكن الصور متكونش اتحفظت. راجع ملفات العرض', ['listing.notReady']],
  backup: ['آخر تغييرات ممكن تكون من غير نسخة. اطلب من المسؤول يراجع النسخ الاحتياطي', []],
  connectionsDaily: ['الاتصال ممكن يكون مقطوع. راجع حالة الربط قبل الاعتماد على الرسائل', []],
  groupSort: ['ممكن فرص جديدة لسه متفرزتش. راجع منشورات الجروبات', []],
  groupReply: ['ممكن ردود تكون متأخرة. راجع التعليقات قبل الرد', []],
  dealMoney: ['أرقام الصفقة ممكن تكون قديمة. راجع الدفعات قبل الحساب', []],
  variableRows: ['التكاليف المتغيرة ممكن تكون ناقصة. راجع المصاريف', []],
  marketNote: ['ملخص السوق ممكن يكون قديم. راجع الأسعار قبل النشر', []],
  nudge: ['ممكن فيه رسائل معلقة. راجع المحادثات المفتوحة', []],
  areaPriceRollup: ['تقدير المنطقة ممكن يكون قديم. راجع عروض المنطقة', []],
  officeNightly: ['بيانات المكاتب ممكن تكون قديمة. اتأكد من المكتب', []],
  nurture: ['المتابعات البعيدة ممكن تكون ناقصة. راجع العملاء يدويًا', []],
  stageGaps: ['بيانات المرحلة ممكن تكون ناقصة. راجع ملف العميل', []],
};
for (const period of ['Recent', 'Nightly']) {
  guidance['match' + period] = ['ممكن اقتراحات تكون ناقصة. قارن طلب العميل بالعروض المتاحة', ['match.new']];
  guidance['broker' + period] = ['تصنيف السماسرة ممكن يكون قديم. اتأكد من صفة المتصل', ['broker.suspected']];
  guidance['personMerge' + period] = ['ممكن عميل يكون مكرر. راجع الرقم قبل إضافة عميل', []];
}

export const impact = (job: JobHealth) => guidance[job.key]?.[0] ?? 'راجع السجل الأصلي قبل الاعتماد على النتيجة';
export const affects = (job: JobHealth, type: string) => guidance[job.key]?.[1].includes(type);
export const successTime = (job: JobHealth) => job.lastSuccessAt
  ? 'آخر نجاح ' + new Date(job.lastSuccessAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
  : 'مفيش نجاح مسجّل';
