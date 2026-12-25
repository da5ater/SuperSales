import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { enqueueSnackbar, useRecordId } from 'twenty-sdk/front-component';

import { ListingRepair } from 'src/front-components/listing-repair';
import { widgetLabel } from 'src/front-components/property-widget-labels';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { LISTING_GALLERY_FRONT_COMPONENT } from 'src/ids';
import { type GalleryPhoto } from 'src/media/gallery';

// The معرض الصور widget on a Listing's فيفيا tab: its public photos as thumbnails by shot, and a viewer.

const callRoute = async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
  const response = await fetch(`${process.env.TWENTY_API_URL ?? ''}/s${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json() as Promise<T>;
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', flexDirection: 'column', gap: 8, boxSizing: 'border-box', width: '100%' },
  grid: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  tile: { width: 140, display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' },
  thumbnail: { width: 140, height: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid #e5e5e5', background: '#f4f4f5' },
  caption: { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 },
  chip: { fontSize: 12, padding: '2px 8px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap', alignSelf: 'flex-start' },
  muted: { fontSize: 12, color: '#6b7280' },
  viewer: { display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' },
  full: { maxWidth: '100%', width: 'auto', height: 'auto', maxHeight: '70vh', objectFit: 'contain', borderRadius: 8, alignSelf: 'center' },
  bar: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  button: { padding: '4px 10px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', cursor: 'pointer', fontSize: 13 },
} as const;

const Viewer = ({ photos, index, onIndex, onClose, onImageError }: { photos: GalleryPhoto[]; index: number; onIndex: (index: number) => void; onClose: () => void; onImageError: () => void }) => {
  const { en, t } = useOfficeLanguage();
  const photo = photos[index];
  return (
    <div style={styles.viewer} data-testid="gallery-viewer">
      <div style={styles.bar}>
        <button type="button" style={styles.button} onClick={onClose}>{t('رجوع للصور', 'Back to photos')}</button>
        <button type="button" style={styles.button} disabled={index === 0} onClick={() => onIndex(index - 1)}>{t('السابقة', 'Previous')}</button>
        <button type="button" style={styles.button} disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)}>{t('التالية', 'Next')}</button>
        <span dir="ltr" style={{ ...styles.muted, direction: 'ltr' }}>{`${index + 1} / ${photos.length}`}</span>
      </div>
      <img
        data-testid="gallery-full"
        src={photo.fullUrl}
        alt={photo.name}
        style={photo.widthPx && photo.heightPx ? { ...styles.full, aspectRatio: `${photo.widthPx} / ${photo.heightPx}` } : styles.full}
        onError={onImageError}
      />
      <div style={styles.bar}>
        <bdi>{photo.name}</bdi>
        {photo.shotLabel ? <span style={styles.chip}>{widgetLabel(photo.shotLabel, en)}</span> : null}
        <a href={photo.fullUrl} target="_blank" rel="noopener noreferrer">{t('افتح الصورة كاملة', 'Open full photo')}</a>
      </div>
    </div>
  );
};

const Gallery = () => {
  const { en, t, dir } = useOfficeLanguage();
  const recordId = useRecordId();
  const [photos, setPhotos] = useState<GalleryPhoto[] | null>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Bumped per load so a slow answer for a previous listing is dropped.
  const loadId = useRef(0);
  const reloaded = useRef(false);

  const load = useCallback(() => {
    if (!recordId) return;
    const id = ++loadId.current;
    callRoute<{ photos: GalleryPhoto[] }>('/listing-gallery', { listingId: recordId })
      .then((result) => id === loadId.current && setPhotos(result.photos))
      .catch((error) => {
        if (id !== loadId.current) return;
        setPhotos([]);
        enqueueSnackbar({ message: t('مقدرتش أحمل الصور: ', 'Could not load photos. ') + errorText(error), variant: 'error' });
      });
  }, [recordId]);

  useEffect(() => {
    setPhotos(null);
    setOpenIndex(null);
    reloaded.current = false;
    load();
    return () => {
      loadId.current++;
    };
  }, [load]);

  // Signed urls expire after a day and a replaced file is deleted, so the first broken image asks for fresh
  // urls once; after that a failing tile just shows its caption.
  const onImageError = () => {
    if (reloaded.current) return;
    reloaded.current = true;
    load();
  };

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir}>
      {recordId && <ListingRepair key={recordId} listingId={recordId} />}
      {photos === null ? <span style={styles.muted}>{t('بحمّل الصور...', 'Loading photos…')}</span> : null}
      {photos?.length === 0 ? (
        <>
          <span>{t('مفيش صور عامة على العرض ده', 'No public photos for this listing')}</span>
          <span style={styles.muted}>{t('الصور اللي "مين يشوفه" بتاعها عام بتظهر هنا', 'Photos appear here when “Who can see it?” is set to Public.')}</span>
        </>
      ) : null}
      {photos && photos.length > 0 && openIndex !== null && photos[openIndex] ? (
        <Viewer photos={photos} index={openIndex} onIndex={setOpenIndex} onClose={() => setOpenIndex(null)} onImageError={onImageError} />
      ) : null}
      {photos && photos.length > 0 && openIndex === null ? (
        <div style={styles.grid}>
          {photos.map((photo, index) => (
            <div key={photo.id} role="button" style={styles.tile} data-testid={`gallery-photo-${photo.id}`} tabIndex={0} onClick={() => setOpenIndex(index)} onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setOpenIndex(index);
                }
              }}>
              <img src={photo.thumbnailUrl} alt={photo.name} style={styles.thumbnail} onError={onImageError} />
              <div style={styles.caption}>
                {photo.shotLabel ? <span style={styles.chip}>{widgetLabel(photo.shotLabel, en)}</span> : null}
                <bdi>{photo.name}</bdi>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: LISTING_GALLERY_FRONT_COMPONENT,
  name: 'listing-gallery-front-component',
  description: 'معرض الصور: the public photos of a listing as thumbnails by shot, with a full-photo viewer',
  component: Gallery,
});
