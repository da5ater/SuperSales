import { describe, expect, it } from 'vitest';

import { type VideoProbe } from 'src/posts/mp4-probe';
import { photoIssues, videoFit, videoIssues } from 'src/posts/specs';

const reel = (over: Partial<VideoProbe['video'] & { durationSeconds: number; audio: string | null }> = {}): VideoProbe => ({
  container: 'mp4',
  durationSeconds: over.durationSeconds ?? 30,
  video: { codec: over.codec ?? 'avc1', width: over.width ?? 1080, height: over.height ?? 1920, fps: over.fps === undefined ? 30 : over.fps },
  audio: over.audio === null ? null : { codec: over.audio ?? 'mp4a' },
});
const MB = 1024 * 1024;

describe('videoIssues', () => {
  it('passes a 1080x1920 H.264/AAC reel at 30 fps', () => {
    expect(videoIssues(reel(), 40 * MB)).toEqual([]);
    expect(videoIssues(reel({ codec: 'hvc1', audio: null }), 40 * MB)).toEqual([]);
  });

  it('flags each thing Facebook rejects or re-encodes', () => {
    expect(videoIssues(reel({ codec: 'mp4v' }), 40 * MB)).toEqual(['الفيديو متصدّر بـ mp4v: صدّره H.264']);
    expect(videoIssues(reel({ audio: 'ac-3' }), 40 * MB)).toEqual(['الصوت متصدّر بـ ac-3: صدّره AAC']);
    expect(videoIssues(reel({ fps: 15 }), 40 * MB)).toEqual(['الفريمات 15 في الثانية: لازم من 24 لـ 60']);
    expect(videoIssues(reel({ width: 480, height: 854 }), 20 * MB)[0]).toContain('صغير');
    expect(videoIssues(reel({ durationSeconds: 2 }), 2 * MB)).toEqual(['الريل أقصر من 3 ثواني']);
    expect(videoIssues(reel({ durationSeconds: 120 }), 100 * MB)[0]).toContain('الريل لحد 90 ثانية');
    expect(videoIssues(reel({ durationSeconds: 10 }), 100 * MB)[0]).toContain('ميجابت');
    expect(videoIssues(reel(), 1100 * MB)).toContain('الملف أكبر من 1 جيجا');
  });

  it('says a landscape video goes out as a plain video, not a reel', () => {
    expect(videoIssues(reel({ width: 1920, height: 1080 }), 40 * MB)).toEqual(['المقاس 1920x1080 مش طولي 9:16: هيتنشر فيديو عادي مش ريل']);
  });

  it('says an unreadable file should be exported again', () => {
    expect(videoIssues(null, 10)).toEqual(['الملف مش MP4 ولا MOV أو مش بيتقري: صدّره MP4 تاني']);
  });
});

describe('videoFit', () => {
  it('is a reel only when vertical 9:16 and at most 90 seconds', () => {
    expect(videoFit(1080, 1920, 30)).toBe('REEL');
    expect(videoFit(1080, 1920, 91)).toBe('VIDEO');
    expect(videoFit(1920, 1080, 30)).toBe('VIDEO');
    expect(videoFit(1080, 1350, 30)).toBe('VIDEO');
    expect(videoFit(null, null, null)).toBe('VIDEO');
  });
});

describe('photoIssues', () => {
  it('takes JPG and PNG and flags HEIC and huge files', () => {
    expect(photoIssues('image/jpeg', 2 * MB)).toEqual([]);
    expect(photoIssues('image/heic', 2 * MB)).toEqual(['الصورة نوعها image/heic: صدّرها JPG أو PNG']);
    expect(photoIssues('image/png', 12 * MB)).toEqual(['الصورة أكبر من 10 ميجا: صدّرها أصغر']);
  });
});
