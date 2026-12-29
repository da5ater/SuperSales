import { uid } from 'src/ids';
import { staleBefore } from 'src/jobs/freshness';
import { approved, prompts } from 'src/vivia/answer';
import { repliesEnabled } from 'src/vivia/limited-replies';

export type Listing = {
  id: string; propertyId: string; status: string; updatedAt: string; lastConfirmedAt: string;
  property: { id: string; deletedAt: string | null } | null; limitedReplies: string | null; installmentYears: number | null;
  askingPrice: { amountMicros: string | number; currencyCode: string } | null;
};
export type Evidence = Parameters<typeof approved>[0];
export const pageMapping = (
  question: { id: string; commentText: string | null; postKey: string; updatedAt: string },
  post: { id: string; updatedAt: string },
  listing: { id: string; name?: string | null; updatedAt: string },
) => uid(JSON.stringify([question.id, question.commentText, question.postKey, question.updatedAt, post.id, post.updatedAt,
  listing.id, listing.name, listing.updatedAt]));

export type Review = { message: string; reviewKey?: string; canTakeOver?: boolean; source?: string; text?: string; parent?: string; revision?: string; receipt?: string };

export const pageQuestion = (words: string) => {
  const question = words.trim().replace(/[؟?]$/, '').trim();
  return /^ينفع تقسيط (على )?(خمس|٥|5) سنين$/.test(question) ? prompts.terms : question;
};

export const pageAnswer = (
  words: string, listing: Listing, caption: string | null, evidence: Evidence[], now: Date, identity: string[],
): Review => {
  if (!listing.propertyId || listing.property?.id !== listing.propertyId || listing.property.deletedAt !== null || listing.status !== 'AVAILABLE') return { message: 'راجع ربط العقار وحالة العرض المتاح' };
  if (!(new Date(listing.lastConfirmedAt) > staleBefore(now) && new Date(listing.lastConfirmedAt) <= now)) return { message: 'التأكيد قديم أو ناقص، أكّد العرض تاني' };
  if (!repliesEnabled(listing)) return { message: 'فيفيا موقوفة للعرض ده. راجع إذن الرد بالمعلومات المؤكدة.' };
  const question = pageQuestion(words);
  let text: string;
  let source: string;
  if (question === 'بكام') {
    const micros = Number(listing.askingPrice?.amountMicros);
    const price = micros / 1e6;
    const lines = caption?.split(/\r?\n/).filter((line) => line.trim().startsWith('السعر المعلن')) ?? [];
    if (!Number.isSafeInteger(micros) || !Number.isInteger(price) || price <= 0 || listing.askingPrice?.currencyCode !== 'EGP' ||
        lines.length !== 1 || lines[0].trim() !== 'السعر المعلن: ' + price + ' جنيه') {
      return { message: 'السعر مش معلن أو مختلف، راجع السعر المعلن في البوست' };
    }
    text = 'السعر المطلوب ' + price.toLocaleString('ar-EG') + ' جنيه.';
    source = 'السعر المطلوب مطابق للسعر المعلن في البوست';
  } else if (question === 'لسه متاحة') {
    text = 'أيوه، لسه متاحة.';
    source = 'حالة العرض متاح';
  } else if (question === prompts.terms) {
    const terms = evidence.map((item) => approved(item, listing, listing.propertyId, now)).filter((item) => item?.question === prompts.terms);
    if (terms.length !== 1 || !terms[0]) return { message: 'مدة التقسيط مش مؤكدة، راجع واعتمد إجابة الخمس سنين' };
    text = terms[0].answer;
    source = 'إجابة التقسيط المعتمدة للعرض';
  } else return { message: 'السؤال محتاج مراجعة، استلم التعليق بنفسك' };
  return { message: 'معاينة علنية في التجربة فقط', text, source: source + ' · آخر تأكيد ' + new Date(listing.lastConfirmedAt).toLocaleDateString('ar-EG'),
    revision: uid(JSON.stringify([identity, words, listing, caption, evidence, text])) };
};
