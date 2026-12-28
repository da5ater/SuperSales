import { prompts, type Topic } from 'src/vivia/answer';

export const hooks = ['hook1', 'hook2', 'hook3'] as const;
export const fields = [...hooks, 'script', 'page', 'reel', 'cover', 'questions'] as const;
export const focuses = ['layout', 'light', 'approach'] as const;
type Focus = (typeof focuses)[number];
export type Field = (typeof fields)[number];
type Copy = Record<Field, string>;
export type Draft = Copy & { focus: Focus; suggestions: boolean; shots: boolean[]; edited: Field[] };
export const blankDraft = (): Draft => ({
  focus: 'layout', suggestions: false, edited: [], shots: [false, false, false, false],
  hook1: '', hook2: '', hook3: '', script: '', page: '', reel: '', cover: '', questions: '',
});

export type Evidence = {
  price: string | null;
  confirmedAt: string | null;
  terms: { id: string; answer: string } | null;
  asked: Topic[];
};
type Target = { campaignId: string; listingId: string };
export type Brief = { draft: Draft; evidence: Evidence; revision: number; evidenceKey: string };
export type BriefRequest = Target & ({ action: 'read' } | ({ action: 'save' } & Omit<Brief, 'evidence'>));
export type BriefReply =
  | ({ ok: true } & Brief)
  | { ok: false; reason: 'forbidden' | 'unavailable' | 'invalid' | 'conflict' | 'failed' };

const angles = {
  layout: 'تقسيمة المكان', light: 'النور الطبيعي', approach: 'الطريق للمدخل',
};

export const buyerCues = {
  floor: 'الدور', rooms: 'عدد الأوض', size: 'المساحة', gas: 'عداد الغاز', terms: 'طريقة الدفع',
};

export const editText = (draft: Draft, field: Field, text: string): Draft => ({
  ...draft, [field]: text, edited: [...new Set([...draft.edited, field])],
});

const openings = (focus: Focus, { asked }: Evidence) => ({
  hook1: [`عايز تشوف ${angles[focus]} بعينك؟`, `خلينا نبدأ من ${angles[focus]}.`],
  hook2: asked.length
    ? [`بتسأل عن ${buyerCues[asked[0]]} قبل المعاينة؟`, `${buyerCues[asked[0]]} يفرق معاك في القرار؟`]
    : ['إيه أول حاجة هتبص عليها لو جيت تعاين؟', 'قبل ما تحدد ميعاد معاينة، ركّز في اللقطة دي.'],
  hook3: ['الصور لوحدها مش كفاية، تعالى نلف سوا.', 'جرّب تتخيل يومك هنا وإحنا بنلف.'],
});

export const regenerate = (draft: Draft, evidence: Evidence, hook: (typeof hooks)[number]) => {
  const choices = openings(draft.focus, evidence)[hook];
  const current = draft[hook];
  if (!draft.suggestions || draft.edited.includes(hook)) return draft;
  return { ...draft, [hook]: current === choices[0] ? choices[1] : choices[0] };
};

export const toggleSuggestions = (draft: Draft, evidence: Evidence): Draft => {
  if (draft.suggestions) return { ...draft, suggestions: false };
  const angle = angles[draft.focus];
  const { hook1, hook2, hook3 } = openings(draft.focus, evidence);
  const suggestions: Copy = {
    hook1: hook1[0], hook2: hook2[0], hook3: hook3[0],
    script: `تعالى نبدأ من المدخل. بص على ${angle} وإحنا ماشيين. تحب نقرّب على إيه في المعاينة؟`,
    page: `صوّرنا الجولة دي عشان تشوف ${angle} بنفسك. لو حابب تعاين ابعتلنا على الصفحة.`,
    reel: `بص على ${angle} وقولنا إيه اللي يهمك تشوفه أكتر.`,
    cover: `لقطة من تصويرنا توضّح ${angle} وعليها «تعالى نلف سوا»`,
    questions: [...new Set([...evidence.asked.map((topic) => topic === 'terms' ? 'طريقة الدفع إيه؟' : prompts[topic]), 'المطلوب كام؟', 'ينفع أعاين إمتى؟'])].join('\n'),
  };
  const next = { ...draft, suggestions: true };
  for (const field of fields) if (!draft.edited.includes(field)) next[field] = suggestions[field];
  return next;
};

export const validDraft = (draft: Draft) =>
  !!draft && Object.keys(draft).length === fields.length + 4 && focuses.includes(draft.focus) &&
  typeof draft.suggestions === 'boolean' && Array.isArray(draft.shots) && draft.shots.length === 4 &&
  Array.isArray(draft.edited) && draft.edited.length <= fields.length && draft.edited.every((field) => fields.includes(field)) &&
  draft.shots.every((shot) => typeof shot === 'boolean') &&
  fields.every((field) => {
    const text = draft[field];
    if (typeof text !== 'string' || text.length > 2000) return false;
    const words = text.normalize('NFKD').replace(/[\p{M}\p{Cf}ـ]/gu, '');
    return !/[\p{N}@]|https?:|wa\.me|www\.|whatsapp|deposit|egp|المالك|آخر سعر|اخر سعر|تليفون|واتس|الحد الادنى|اقل سعر|تقسيط|اقساط|قسط|مقدم|جنيه|مليون|دولار|كاش|نقدا|cash|install?ment/iu.test(words);
  });
