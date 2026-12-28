import type { Edit } from 'src/marketing/media-contract';

export type CutDraft = Pick<Edit, 'shots' | 'photos' | 'subtitle'> & {
  start: string; end: string; cover: string;
};

export const draftFor = (edit?: Edit): CutDraft => ({
  shots: edit?.shots ?? [], photos: edit?.photos ?? [], subtitle: edit?.subtitle ?? '',
  start: String(edit?.start ?? 0), end: String(edit?.end ?? ''), cover: String(edit?.cover ?? 0),
});

export const moveEarlier = (ids: string[], id: string) => {
  const i = ids.indexOf(id);
  if (i < 1) return ids;
  const next = [...ids];
  next.splice(i, 1);
  next.splice(i - 1, 0, id);
  return next;
};

const seconds = (value: string) => {
  const normalized = value.trim().replace(/[٠-٩]/g, (n) => String(n.charCodeAt(0) - 1632)).replace('٫', '.');
  return /^(?:\d+\.?\d*|\.\d+)$/.test(normalized) ? Number(normalized) : NaN;
};

export const toEdit = (draft: CutDraft): Edit | null => {
  const { shots, photos } = draft;
  const start = seconds(draft.start);
  const end = seconds(draft.end);
  const cover = seconds(draft.cover);
  const subtitle = draft.subtitle.trim();
  if (!shots.length || shots.length > 8 || !subtitle || subtitle.length > 150 ||
      !(start <= cover && cover < end && end - start <= 90 && end >= start + 0.1)) return null;
  return { shots, photos, start, end, cover, subtitle };
};
