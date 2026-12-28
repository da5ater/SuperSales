import { useState } from 'react';

import { readSerializedValue } from 'src/front-components/serialized-value';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { type CutDraft, moveEarlier } from 'src/marketing/cut-draft';
import { type Asset } from 'src/marketing/media-contract';

const stack = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 } as const;
const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;
const control = {
  background: 'transparent', border: '1px solid #94a3b888', borderRadius: 6, boxSizing: 'border-box',
  minHeight: 40, minWidth: 0, maxWidth: '100%', padding: '6px 10px', color: 'inherit', font: 'inherit',
} as const;
const button = { ...control, cursor: 'pointer' };

type Props = { media: Asset[]; draft: CutDraft; change: (patch: Partial<CutDraft>) => void; busy: boolean };

export const CutForm = ({ media, draft, change, busy }: Props) => {
  const { t, dir } = useOfficeLanguage();
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [paused, setPaused] = useState<{ id: string; time: number }>();
  const recordFrame = (id: string, event: unknown, selected = true) => {
    type Position = { currentTime?: number; duration?: number; paused?: boolean };
    const outer = event as Position & { detail?: Position };
    const { currentTime, duration, paused: stopped } = outer.detail ?? outer;
    if (duration && Number.isFinite(duration)) setDurations((before) => ({ ...before, [id]: duration }));
    if (selected && stopped && currentTime !== undefined && Number.isFinite(currentTime)) setPaused({ id, time: currentTime });
  };
  const input = (key: 'start' | 'end' | 'cover' | 'subtitle') => (event: unknown) => {
    change({ [key]: readSerializedValue(event) ?? draft[key] });
  };
  const group = (key: 'shots' | 'photos') => {
    const video = key === 'shots';
    const chosen = draft[key];
    const assets = media.filter((m) => video ? m.kind === 'VIDEO' && m.stage === 'RAW' : m.kind === 'PHOTO');
    const available = assets.filter((m) => !chosen.includes(m.id));
    const label = video ? t('اللقطات الأصلية', 'Original footage') : t('مجموعة الصور (اختياري)', 'Photo set (optional)');
    return <div style={stack} role="group" aria-label={label}>
      <strong>{label} · <bdi>{chosen.length} / {video ? 8 : 100}</bdi></strong>
      {!assets.length && <span>{video
        ? t('ضيف فيديو خام للعرض أو العقار من الوسائط.', 'Add raw footage to the listing or property in Media.')
        : t('مفيش صور متاحة.', 'No photos available.')}</span>}
      {chosen.map((id, index) => {
        const asset = assets.find((item) => item.id === id);
        const name = asset?.name || t('ملف مش متاح', 'Unavailable file');
        const offset = chosen.slice(0, index).reduce((total, prior) => total + durations[prior], 0);
        return <div key={id} style={{ ...row, background: '#94a3b815', borderRadius: 8, padding: 8 }}>
          {asset && (video
            ? <video data-testid={`media-source-${id}`} controls playsInline preload="metadata" src={asset.url} aria-label={name}
                style={{ width: 288, maxWidth: '100%', height: 180, background: '#111', borderRadius: 6 }}
                onLoadedMetadata={(event) => recordFrame(id, event, false)} onPlay={() => setPaused(undefined)}
                onPause={(event) => recordFrame(id, event)} onSeeked={(event) => recordFrame(id, event)} />
            : <img src={asset.url} alt={name} style={{ objectFit: 'cover', width: 88, height: 72, borderRadius: 6 }} />)}
          <div style={{ ...stack, flex: '1 1 180px' }}>
            <strong>{index + 1} · <bdi>{name}</bdi></strong>
            <div style={row}>
              {index > 0 && <button type="button" data-testid={`media-up-${id}`} style={button} disabled={busy}
                aria-label={`${t('قدّم', 'Move earlier')} ${name}`}
                onClick={() => change({ [key]: moveEarlier(chosen, id) })}>{t('قدّم', 'Move earlier')}</button>}
              <button type="button" data-testid={`media-remove-${id}`} style={button} disabled={busy}
                aria-label={`${t('شيل من النسخة', 'Remove from cut')} ${name}`}
                onClick={() => change({ [key]: chosen.filter((item) => item !== id) })}>{t('شيل من النسخة', 'Remove from cut')}</button>
              {video && paused?.id === id && Number.isFinite(offset) && paused.time < durations[id] &&
                <button type="button" style={button} disabled={busy} data-testid={`media-frame-${id}`}
                  onClick={() => change({ cover: (offset + paused.time).toFixed(2) })}>
                  {t('اختار الغلاف عند', 'Use frame at')} <bdi>{(offset + paused.time).toFixed(2)} {t('ث', 's')}</bdi>
                </button>}
            </div>
          </div>
        </div>;
      })}
      <div style={row}>
        {available.map((asset) => <button key={asset.id} type="button" data-testid={`media-add-${asset.id}`}
          style={{ ...button, ...row }} disabled={busy || chosen.length >= (video ? 8 : 100)}
          onClick={() => change({ [key]: [...chosen, asset.id] })}>
          {!video && <img src={asset.url} alt="" style={{ width: 52, height: 44, objectFit: 'cover', borderRadius: 4 }} />}
          {t('ضيف', 'Add')} <bdi>{asset.name}</bdi>
          {video && !!asset.durationSeconds && <bdi>{asset.durationSeconds} {t('ث', 's')}</bdi>}
        </button>)}
      </div>
    </div>;
  };
  return <div style={{ ...stack, direction: dir, gap: 16, overflowWrap: 'anywhere' }}>
    {group('shots')}
    <div style={stack}>
      <strong>{t('قصّ الفيديو بالطول', 'Trim the vertical cut')} · <bdi>9:16</bdi></strong>
      <span>{t('احسب الثواني من أول لقطة. وقّف الفيديو عند الغلاف أو اكتب وقته بين البداية والنهاية. أقصى مدة ٩٠ ثانية.',
        'Count seconds from the first shot. Pause to pick a cover or enter its time inside the cut. Maximum 90 seconds.')}</span>
      <div style={row}>
        {(['start', 'end', 'cover'] as const).map((key) => <label key={key} style={{ ...stack, flex: '1 1 100px' }}>
          {key === 'start' ? t('البداية', 'Start') : key === 'end' ? t('النهاية', 'End') : t('الغلاف', 'Cover')}
          <input style={{ ...control, direction: 'ltr' }} inputMode="decimal" type="text" data-testid={`media-${key}`} disabled={busy}
            value={draft[key]} onInput={input(key)} onChange={input(key)} />
        </label>)}
      </div>
    </div>
    <label style={stack}>
      <span>{t('اسمع التسجيل وراجع الترجمة العربي', 'Listen to the recording and check the Arabic subtitle')} · <bdi>{draft.subtitle.length} / 150</bdi></span>
      <textarea lang="ar" maxLength={150} rows={2} style={{ ...control, direction: 'rtl' }} data-testid="media-subtitle" value={draft.subtitle}
        disabled={busy} onInput={input('subtitle')} onChange={input('subtitle')} />
    </label>
    <small>{t('الصور منفصلة عن الفيديو المصدّر.', 'Photos stay separate from the rendered video.')}</small>
    {group('photos')}
  </div>;
};
