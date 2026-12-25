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
  root: { direction: 'rtl', fontFamily: 'inherit', padding: 12, display: 'flex', gap: 10, overflowX: 'auto', boxSizing: 'border-box', width: '100%', alignItems: 'stretch' },
  card: { display: 'flex', flexDirection: 'column', gap: 4, flex: '0 0 200px', padding: 8, border: '1px solid #e5e5e5', borderRadius: 8, background: '#fff', cursor: 'pointer', textAlign: 'right', font: 'inherit' },
  photo: { width: '100%', height: 90, objectFit: 'cover', borderRadius: 6, background: '#f3f4f6' },
  placeholder: { width: '100%', height: 90, borderRadius: 6, background: '#f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9ca3af', fontSize: 12 },
  title: { fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  price: { fontSize: 13 },
  row: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
  chip: { fontSize: 11, padding: '1px 6px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', whiteSpace: 'nowrap' },
  muted: { fontSize: 12, color: '#6b7280', overflowWrap: 'anywhere' },
} as const;

const NewListings = () => {
  const [cards, setCards] = useState<Card[] | null>(null);
  // The stream is up and listening: verify waits for this instead of a sleep.
  const [live, setLive] = useState(false);
  const reload = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    try {
      setCards((await callRoute<{ cards: Card[] }>('/new-listings', {})).cards);
    } catch (error) {
      enqueueSnackbar({ message: `مقدرتش أحمل العروض الجديدة: ${error instanceof Error ? error.message : String(error)}`, variant: 'error' });
    }
  }, []);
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
      if (!marked.ok) throw new Error(marked.reason ?? 'ماتسجلش');
    } catch (error) {
      enqueueSnackbar({ message: `مقدرتش أسجل إنك شفت العرض: ${error instanceof Error ? error.message : String(error)}`, variant: 'warning' });
    }
    void navigate(AppPath.RecordShowPage, { objectNameSingular: 'listing', objectRecordId: card.id });
  };

  return (
    <div style={styles.root} dir="rtl" data-testid={live ? 'new-listings-live' : 'new-listings'}>
      {cards === null ? <span style={styles.muted}>بحمّل...</span> : null}
      {cards?.length === 0 ? <span style={styles.muted} data-testid="new-listings-empty">مفيش عروض جديدة</span> : null}
      {cards?.map((card) => (
        <button key={card.id} type="button" style={styles.card} data-testid={`new-listing-${card.id}`} onClick={() => void open(card)}>
          {card.photoUrl ? <img src={card.photoUrl} alt="" style={styles.photo} /> : <div style={styles.placeholder}>من غير صورة</div>}
          <span style={styles.title}><bdi>{card.name}</bdi></span>
          {card.area ? <span style={styles.muted}><bdi>{card.area}</bdi></span> : null}
          {card.price ? <span style={styles.price}><bdi>{card.price}</bdi></span> : null}
          <span style={styles.row}>
            {card.deal ? <span style={styles.chip}>{card.deal}</span> : null}
            {card.channel ? <span style={styles.chip}>{card.channel}</span> : null}
          </span>
          <span style={styles.muted}>مين جاب العرض للمكتب؟ <bdi>{card.sourcedBy || 'مش معروف'}</bdi></span>
          <span style={styles.muted}>سجّل العرض · <bdi>{card.recordedBy || 'مش معروف'}</bdi></span>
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
