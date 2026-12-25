import { type OfficeEvidence } from 'src/jobs/office-evidence';

const roles: Record<string, string> = { BROKER: 'سمسار', NOT_BROKER: 'مش سمسار', OUR_REALTOR: 'وسيط معانا' };
const likelihood: Record<string, string> = { HIGH: 'عالي', MEDIUM: 'متوسط', LOW: 'ضعيف' };

export const personRole = ({ brokerStatus, brokerLikelihood }: Pick<OfficeEvidence['people'][number], 'brokerStatus' | 'brokerLikelihood'>) => {
  const role = roles[brokerStatus ?? ''] ?? 'لسه محدش حدّدها';
  const estimate = likelihood[brokerLikelihood ?? ''] ?? 'لسه ما اتحسبش';
  return `الصفة المسجّلة: ${role} · احتمال إنه سمسار: ${estimate}`;
};

export const checkStatus = ({ state, count }: Pick<OfficeEvidence, 'state' | 'count'>) => {
  switch (state) {
    case 'pending': return 'لسه ما حسبناش المنشورات';
    case 'running': return 'بنحسب المنشورات دلوقتي…';
    case 'failed': return 'آخر محاولة للحساب ما كملتش';
    case 'stale': return 'العدد محتاج تحديث';
    case 'restricted': return 'تفاصيل المنشورات مش متاحة بصلاحياتك';
    case 'checked': return count ? 'الحساب محدّث' : 'راجعنا آخر ٣٦٥ يوم وملقيناش منشورات';
  }
};
