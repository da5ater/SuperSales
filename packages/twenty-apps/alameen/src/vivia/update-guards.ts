import { type TextFact } from 'src/vivia/checklist';

// Twenty rewrites only the first table alias per SQL condition on custom-object
// updates. DATE_TIME eq expands to two references within a single millisecond.
export const sameUpdate = (timestamp: string) => {
  const start = Date.parse(timestamp);
  const end = new Date(start + 1).toISOString();
  return `and: [{ updatedAt: { gte: "${new Date(start).toISOString()}" } }, { updatedAt: { lt: "${end}" } }]`;
};

// TEXT is NULL and eq "" also expand to two references. Test SQL NULL and
// empty text separately, even when a competing revision landed in the same ms.
export const textRevision = (field: 'authorName' | 'limitedReplies' | 'reviewState' | 'replyState' | 'version' | TextFact, prior: string | null) =>
  prior ? `${field}: { eq: ${JSON.stringify(prior)} }`
    : `or: [{ not: { ${field}: { is: NOT_NULL } } }, { ${field}: { in: [""] } }]`;
