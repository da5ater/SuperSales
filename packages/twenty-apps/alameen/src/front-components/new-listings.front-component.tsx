import { reportText } from 'src/front-components/report-language';
import { useOfficeLanguage } from 'src/front-components/use-office-language';
import { useCallback, useEffect, useRef, useState } from 'react';
import { defineFrontComponent } from 'twenty-sdk/define';
import { AppPath, enqueueSnackbar, navigate } from 'twenty-sdk/front-component';

import { accessToken, apiUrl, callRoute, refreshAccessToken } from 'src/front-components/app-route';
import { NEW_LISTINGS_FRONT_COMPONENT } from 'src/ids';
import { listenToObject } from 'src/pulse/live';
import { type Card, msUntilNextExpiry } from 'src/pulse/new-listings';

// جديد on اليوم: the listings made or listed in the last 48 hours that this user has not opened, newest first.
// Live: it hears Twenty's event stream for listings and reloads on each event, so a listing made through the API
// shows without a refresh. Opening a card marks the listing seen for this user and opens it.

const styles = {
  root: { fontFamily: 'inherit', padding: 12, display: 'flex', gap: 10, overflowX: 'auto', boxSizing: 'border-box', width: '100%', alignItems: 'stretch' },
  card: { display: 'flex', flexDirection: 'column', gap: 4, flex: '0 0 200px', padding: 8, border: '1px solid #e5e5e5', borderRadius: 8, background: '#fff', cursor: 'pointer', textAlign: 'start', font: 'inherit' },
  photo: { width: '100%', height: 90, objectFit: 'cover', borderRadius: 6, background: '#f3f4f6' },
  placeholder: { width: '100%', height: 90, borderRadius: 6, background: '#f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9ca3af', fontSize: 12 },
  title: { fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  price: { fontSize: 13 },
  row: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
  chip: { fontSize: 11, padding: '1px 6px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  muted: { fontSize: 12, color: '#6b7280', overflowWrap: 'anywhere' },
} as const;

const NewListings = () => {
  const { dir, t, en } = useOfficeLanguage();
  const [cards, setCards] = useState<Card[] | null>(null);
  // The stream is up and listening: verify waits for this instead of a sleep.
  const [live, setLive] = useState(false);
  const reload = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    try {
      setCards((await callRoute<{ cards: Card[] }>('/new-listings', {})).cards);
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أحمل العروض الجديدة', 'Could not load new listings')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
    }
  }, [t]);
  reload.current = () => void load();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A burst of events (a job touching many listings) costs one reload.
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => reload.current(), 250);
    };
    const stop = listenToObject({
      url: `${apiUrl()}/metadata`,
      authorization: accessToken,
      refresh: refreshAccessToken,
      // listingSeen too: a listing opened in another tab, on another device or through شافه leaves this strip.
      objectNames: ['listing', 'listingSeen'],
      onEvent: soon,
      // Also what happened while the stream was down.
      onConnected: () => {
        setLive(true);
        soon();
      },
    });
    reload.current();
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  // A card passes 48 h with no event at all: reload when the next one does.
  useEffect(() => {
    const wait = msUntilNextExpiry(cards ?? [], new Date());
    if (wait === null) return;
    const timer = setTimeout(() => reload.current(), Math.max(wait, 1000));
    return () => clearTimeout(timer);
  }, [cards]);

  const open = async (card: Card) => {
    // The card leaves at once; the route writes the seen row, and the page opens only after it is saved so the
    // strip is already right when the user comes back.
    setCards((current) => current?.filter((item) => item.id !== card.id) ?? current);
    try {
      const marked = await callRoute<{ ok: boolean; reason?: string }>('/new-listings/seen', { listingId: card.id });
      if (!marked.ok) throw new Error(marked.reason ? reportText(marked.reason, en) : t('ماتسجلش', 'Not saved'));
    } catch (error) {
      enqueueSnackbar({ message: `${t('مقدرتش أسجل إنك شفت العرض', 'Could not mark the listing as seen')}: ${error instanceof Error ? error.message : String(error)}`, variant: 'warning' });
    }
    void navigate(AppPath.RecordShowPage, { objectNameSingular: 'listing', objectRecordId: card.id });
  };

  return (
    <div style={{ ...styles.root, direction: dir }} dir={dir} data-testid={live ? 'new-listings-live' : 'new-listings'}>
      {cards === null ? <span style={styles.muted}>{t('بحمّل...', 'Loading…')}</span> : null}
      {cards?.length === 0 ? <span style={styles.muted} data-testid="new-listings-empty">{t('مفيش عروض جديدة', 'No new listings')}</span> : null}
      {cards?.map((card) => (
        <button key={card.id} type="button" style={styles.card} data-testid={`new-listing-${card.id}`} onClick={() => void open(card)}>
          {card.photoUrl ? <img src={card.photoUrl} alt="" style={styles.photo} /> : <div style={styles.placeholder}>{t('من غير صورة', 'No photo')}</div>}
          <span style={styles.title}><bdi>{card.unnamed ? t('عرض من غير اسم', 'Unnamed listing') : card.name}</bdi></span>
          {card.area ? <span style={styles.muted}><bdi>{card.area}</bdi></span> : null}
          {card.price ? <span style={styles.price}><bdi>{reportText(card.price, en)}</bdi></span> : null}
          <span style={styles.row}>
            {card.deal ? <span style={styles.chip}>{reportText(card.deal, en)}</span> : null}
            {card.channel ? <span style={styles.chip}>{reportText(card.channel, en)}</span> : null}
          </span>
          <span style={styles.muted}>{t('مين جاب العرض للمكتب؟', 'Who brought the listing to the office?')} <bdi>{card.sourcedBy || t('مش معروف', 'Unknown')}</bdi></span>
          <span style={styles.muted}>{t('سجّل العرض ·', 'Listing recorded by ·')} <bdi>{card.recordedBy || t('مش معروف', 'Unknown')}</bdi></span>
        </button>
      ))}
    </div>
  );
};

export default defineFrontComponent({
  universalIdentifier: NEW_LISTINGS_FRONT_COMPONENT,
  name: 'new-listings-front-component',
  description: 'جديد: listings made or listed in the last 48 hours that this user has not opened',
  component: NewListings,
});
