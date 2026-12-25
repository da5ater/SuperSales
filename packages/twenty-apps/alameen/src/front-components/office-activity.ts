import { type OfficeEvidence } from 'src/jobs/office-evidence';

const arabic = (source: string, _translation: string) => source;

export const personRole = ({ brokerStatus, brokerLikelihood }: Pick<OfficeEvidence['people'][number], 'brokerStatus' | 'brokerLikelihood'>, t = arabic) => {
  const roles: Record<string, string> = { BROKER: t('سمسار', 'Broker'), NOT_BROKER: t('مش سمسار', 'Not a broker'), OUR_REALTOR: t('وسيط معانا', 'Our agent') };
  const likelihood: Record<string, string> = { HIGH: t('عالي', 'High'), MEDIUM: t('متوسط', 'Medium'), LOW: t('ضعيف', 'Low') };
  const role = roles[brokerStatus ?? ''] ?? t('لسه محدش حدّدها', 'Unassigned');
  const estimate = likelihood[brokerLikelihood ?? ''] ?? t('لسه ما اتحسبش', 'Not calculated');
  return `${t('الصفة المسجّلة', 'Recorded role')}: ${role} · ${t('احتمال إنه سمسار', 'Broker likelihood')}: ${estimate}`;
};

export const checkStatus = ({ state, count }: Pick<OfficeEvidence, 'state' | 'count'>, t = arabic) => {
  switch (state) {
    case 'pending': return t('لسه ما حسبناش المنشورات', 'Posts have not been counted yet');
    case 'running': return t('بنحسب المنشورات دلوقتي…', 'Counting posts…');
    case 'failed': return t('آخر محاولة للحساب ما كملتش', 'The last count did not finish');
    case 'stale': return t('العدد محتاج تحديث', 'The count needs updating');
    case 'restricted': return t('تفاصيل المنشورات مش متاحة بصلاحياتك', 'You do not have permission to see post details');
    case 'checked': return count ? t('الحساب محدّث', 'Count is up to date') : t('راجعنا آخر ٣٦٥ يوم وملقيناش منشورات', 'No posts found in the past 365 days');
  }
};
