import { type VideoProbe } from 'src/posts/mp4-probe';

// What Facebook takes without rejecting or re-encoding a file, checked when the brother uploads it so he can
// fix the export on the spot. Sources (2026-12): Meta's Reels Publishing API guide (MP4, 9:16) and the
// publishing tools' spec sheets for the numbers Meta does not print (540x960 minimum, 3 to 90 seconds,
// 24 to 60 fps, H.264/H.265/VP9/AV1 video, AAC audio, 25 Mbps, 1 GB).
export const FACEBOOK = {
  reelMinWidth: 540,
  reelMinHeight: 960,
  reelMinSeconds: 3,
  reelMaxSeconds: 90,
  // Width over height of 9:16 is 0.5625; a few pixels of crop either way still reads as 9:16.
  reelRatio: { min: 0.54, max: 0.585 },
  minFps: 23.5,
  maxFps: 60.5,
  videoCodecs: ['avc1', 'avc3', 'hvc1', 'hev1', 'vp09', 'av01'],
  audioCodecs: ['mp4a'],
  maxVideoBytes: 1024 * 1024 * 1024,
  maxBitsPerSecond: 25_000_000,
  photoTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  maxPhotoBytes: 10 * 1024 * 1024,
} as const;

// A video Facebook shows as a reel (vertical 9:16, short enough), or as a plain page video.
export type VideoFit = 'REEL' | 'VIDEO';

export const videoFit = (width: number | null, height: number | null, seconds: number | null): VideoFit => {
  if (!width || !height) return 'VIDEO';
  const ratio = width / height;
  const vertical = ratio >= FACEBOOK.reelRatio.min && ratio <= FACEBOOK.reelRatio.max;
  return vertical && (seconds === null || seconds <= FACEBOOK.reelMaxSeconds) ? 'REEL' : 'VIDEO';
};

const megabits = (bitsPerSecond: number) => `${Math.round(bitsPerSecond / 100_000) / 10}`;

// Every problem with one video, in Arabic for the brother. Empty means Facebook takes it as it is.
export const videoIssues = (probe: VideoProbe | null, bytes: number): string[] => {
  if (probe === null) return ['الملف مش MP4 ولا MOV أو مش بيتقري: صدّره MP4 تاني'];
  const issues: string[] = [];
  const { video, audio, durationSeconds } = probe;
  if (video === null) return ['مفيش صورة في الفيديو ده'];

  if (!(FACEBOOK.videoCodecs as readonly string[]).includes(video.codec)) issues.push(`الفيديو متصدّر بـ ${video.codec}: صدّره H.264`);
  if (audio !== null && !(FACEBOOK.audioCodecs as readonly string[]).includes(audio.codec)) issues.push(`الصوت متصدّر بـ ${audio.codec}: صدّره AAC`);
  if (video.fps !== null && (video.fps < FACEBOOK.minFps || video.fps > FACEBOOK.maxFps)) issues.push(`الفريمات ${video.fps} في الثانية: لازم من 24 لـ 60`);
  if (bytes > FACEBOOK.maxVideoBytes) issues.push('الملف أكبر من 1 جيجا');
  if (durationSeconds !== null && durationSeconds > 0 && (bytes * 8) / durationSeconds > FACEBOOK.maxBitsPerSecond) {
    issues.push(`الجودة ${megabits((bytes * 8) / durationSeconds)} ميجابت في الثانية: فيسبوك هيضغطه، خليها 25 أو أقل`);
  }

  const ratio = video.width / video.height;
  const vertical = ratio >= FACEBOOK.reelRatio.min && ratio <= FACEBOOK.reelRatio.max;
  if (!vertical) {
    issues.push(`المقاس ${video.width}x${video.height} مش طولي 9:16: هيتنشر فيديو عادي مش ريل`);
  } else {
    if (video.width < FACEBOOK.reelMinWidth || video.height < FACEBOOK.reelMinHeight) {
      issues.push(`المقاس ${video.width}x${video.height} صغير: الريل أقل حاجة 540x960، والأحسن 1080x1920`);
    }
    if (durationSeconds !== null && durationSeconds < FACEBOOK.reelMinSeconds) issues.push('الريل أقصر من 3 ثواني');
    if (durationSeconds !== null && durationSeconds > FACEBOOK.reelMaxSeconds) issues.push(`الفيديو ${Math.round(durationSeconds)} ثانية: الريل لحد 90 ثانية، هيتنشر فيديو عادي`);
  }
  return issues;
};

export const photoIssues = (contentType: string, bytes: number): string[] => [
  ...((FACEBOOK.photoTypes as readonly string[]).includes(contentType) ? [] : [`الصورة نوعها ${contentType || 'مش معروف'}: صدّرها JPG أو PNG`]),
  ...(bytes > FACEBOOK.maxPhotoBytes ? ['الصورة أكبر من 10 ميجا: صدّرها أصغر'] : []),
];
