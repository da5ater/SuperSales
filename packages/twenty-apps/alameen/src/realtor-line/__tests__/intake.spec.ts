import { describe, expect, it } from 'vitest';

import { type DupeRow } from 'src/realtor-line/dupes';
import { DRAFT_IDLE_MS, cardKey, foldDraft, intake, type IntakeContext, type IntakeEvent, type IntakeMove, isAddPhrase, type RealtorIntake } from 'src/realtor-line/intake';

const AREA = 'a1a00000-0000-4000-8000-0000000b1901';
const LISTING = 'a1a00000-0000-4000-8000-0000000b1911';
const areas = [{ id: AREA, name: 'المنشية (عينة)' }];
const REALTOR_PHONE = '+201099990081';
const OWNER_PHONE = '+201099990085';
const NOW = new Date('2026-12-16T10:00:00Z');
const FULL = 'عندي شقة للبيع في المنشية ١٢٠م ٣ أوض الدور الرابع لوكس مرخصة ب ٢ مليون';
const sameFlat: DupeRow = { listingId: LISTING, price: 1_900_000, propertyType: 'APARTMENT', areaId: AREA, sizeM2: 118, rooms: 3, floor: null, ownerKeys: [] };

// A realtor's chat: each message goes through intake on the fold of the steps before it, and its step is kept.
const chat = (dupes: DupeRow[] = []) => {
  const events: IntakeEvent[] = [];
  let n = 0;
  const send = (text: string, at = new Date(NOW.getTime() + n * 60_000), attachment: IntakeContext['attachment'] = null): IntakeMove => {
    const messageId = `wamid.${++n}`;
    const move = intake(foldDraft(events, NOW), text, { messageId, areas, dupes, realtorPhone: REALTOR_PHONE, appUrl: 'https://crm.example.com', attachment });
    if (move.kind === 'step') events.push({ occurredAt: at.toISOString(), payload: move.payload });
    return move;
  };
  return { send, events, state: () => foldDraft(events, NOW) };
};
const reply = (move: IntakeMove) => (move.kind === 'step' ? move.reply : move.kind);
const payload = (move: IntakeMove) => (move.kind === 'step' ? move.payload : null);

describe('opening a draft', () => {
  it('opens only on an explicit add phrase; a bare word or a described flat is a question', () => {
    for (const text of ['عندي شقة للبيع', 'معايا عرض', 'ضيف شقة', 'عايز أضيف شقة', 'عندي محل للايجار']) expect(isAddPhrase(text), text).toBe(true);
    for (const text of ['عندي', 'ضيف', 'شقة ١٢٠م المنشية ٣ أوض ٢ مليون', 'عندنا شقة ٣ أوض تحت ٢ مليون؟', 'تمام']) expect(isAddPhrase(text), text).toBe(false);
    const { send } = chat();
    expect(send('شقة ١٢٠م المنشية ٣ أوض ٢ مليون')).toEqual({ kind: 'pass' });
    expect(send('تمام')).toEqual({ kind: 'pass' });
  });

  it('takes the facts in the opening message and asks the next missing one', () => {
    const { send, state } = chat();
    const move = send('عندي شقة للبيع في المنشية');
    expect(payload(move)).toMatchObject({ step: 'opened', draftId: 'wamid.1', messageId: 'wamid.1', delta: { propertyType: 'APARTMENT', dealType: 'SALE', areaId: AREA } });
    expect(reply(move)).toContain('فاضل: السعر المطلوب كام؟');
    expect(state()).toMatchObject({ kind: 'collecting', draftId: 'wamid.1' });
  });
});

describe('collecting to publish', () => {
  it('gathers facts over messages, sends the card, and publishes on تمام for the facts shown', () => {
    const { send, state } = chat();
    send('عندي شقة للبيع في المنشية ١٢٠م ٣ أوض');
    expect(reply(send('الدور الرابع لوكس مرخصة ب ٢ مليون'))).toContain('فاضل: رقم المالك إيه؟');
    const card = send('المالك سامي تجربة ٠١٠٩٩٩٩٠٠٨٥');
    expect(payload(card)).toMatchObject({ step: 'summarized', draftId: 'wamid.1' });
    expect(reply(card)).toContain('ملخص العرض');
    expect(reply(card)).toContain('رقم المالك: متسجل');
    const facts = state().kind === 'summary' ? (state() as { facts: object }).facts : null;
    expect(send('تمام')).toEqual({ kind: 'publish', draftId: 'wamid.1', facts, media: [] });
  });

  it('never puts the owner\'s name or phone in a reply', () => {
    const { send } = chat();
    const replies = [send(FULL), send('المالك سامي تجربة ٠١٠٩٩٩٩٠٠٨٥'), send('الدور الخامس')].map(reply).join('\n');
    for (const part of ['سامي', 'تجربة', '0085', '٠٠٨٥', '1099990085']) expect(replies).not.toContain(part);
  });

  it('refuses the realtor\'s own phone as the owner\'s', () => {
    const { send, state } = chat();
    send(FULL);
    const move = send('رقم المالك ٠١٠٩٩٩٩٠٠٨١');
    expect(reply(move)).toContain('ده رقمك إنت');
    expect(payload(move)?.delta).toEqual({});
    expect(state()).toMatchObject({ kind: 'collecting' });
  });

  it('sends the card again, not a publish, when the facts changed after it was shown', () => {
    const { send, events } = chat();
    send(FULL);
    send(`رقم المالك ${OWNER_PHONE}`);
    // A facts step that landed after the card (a racing webhook) without a card of its own.
    events.push({ occurredAt: new Date(NOW.getTime() + 3_600_000).toISOString(), payload: { v: 1, messageId: 'wamid.late', draftId: 'wamid.1', step: 'facts', delta: { price: 2_100_000 } } });
    events.push({ occurredAt: new Date(NOW.getTime() + 3_600_001).toISOString(), payload: { v: 1, messageId: 'wamid.late2', draftId: 'wamid.1', step: 'summarized', delta: {}, shownKey: 'stale' } });
    const move = send('تمام', new Date(NOW.getTime() + 7_200_000));
    expect(payload(move)).toMatchObject({ step: 'summarized' });
    expect(reply(move)).toContain('2.1 مليون');
  });

  it('takes an edit on the card and shows the card again', () => {
    const { send, state } = chat();
    send(FULL);
    send(`رقم المالك ${OWNER_PHONE}`);
    const edit = send('لا السعر ٢٫٢ مليون');
    expect(payload(edit)).toMatchObject({ step: 'summarized', delta: { price: 2_200_000 } });
    expect(state()).toMatchObject({ kind: 'summary', shownKey: cardKey((state() as { facts: object }).facts, []) });
  });

  it('cancels at any open stage', () => {
    const { send, state } = chat();
    send('عندي شقة للبيع');
    expect(payload(send('الغي'))).toMatchObject({ step: 'cancelled' });
    expect(state()).toEqual({ kind: 'none' });
    expect(send('الغي')).toEqual({ kind: 'pass' });
  });

  it('lets a plain question through while a draft is open', () => {
    const { send } = chat();
    send('عندي شقة للبيع');
    expect(send('سعر المتر في شارع الجيش؟')).toEqual({ kind: 'pass' });
    expect(send('ايه اخبار عروضي')).toEqual({ kind: 'pass' });
  });
});

describe('the duplicate check', () => {
  it('asks "same one?" naming type, area, size, price and link, and closes the draft on yes', () => {
    const { send, state } = chat([sameFlat]);
    send(FULL);
    const asked = send(`رقم المالك ${OWNER_PHONE}`);
    expect(payload(asked)).toMatchObject({ step: 'dupAsked', listingId: LISTING });
    expect(reply(asked)).toContain('هي دي نفس الشقة؟');
    expect(reply(asked)).toContain(`شقة · المنشية (عينة) · 118 م²: 1.9 مليون\n  https://crm.example.com/object/listing/${LISTING}`);
    expect(payload(send('أيوه هي'))).toMatchObject({ step: 'duplicate', listingId: LISTING });
    expect(state()).toEqual({ kind: 'none' });
  });

  it('shows the card on no, and does not ask about that listing again after an edit', () => {
    const { send } = chat([sameFlat]);
    send(FULL);
    send(`رقم المالك ${OWNER_PHONE}`);
    const no = send('لا مش هي');
    expect(payload(no)).toMatchObject({ step: 'dupNo', listingId: LISTING });
    expect(reply(no)).toContain('ملخص العرض');
    expect(payload(send('السعر ٢٫١ مليون'))).toMatchObject({ step: 'summarized' });
  });

  it('asks about a listing of the same owner phone without saying why', () => {
    const byOwner: DupeRow = { ...sameFlat, areaId: 'elsewhere', ownerKeys: [OWNER_PHONE] };
    const { send } = chat([byOwner]);
    send(FULL);
    const asked = reply(send(`رقم المالك ${OWNER_PHONE}`));
    expect(asked).toContain('هي دي نفس الشقة؟');
    expect(asked).not.toMatch(/مالك|0085|٠٠٨٥/);
  });
});

describe('fixes from review', () => {
  it('takes a lone value as the answer to the question just asked', () => {
    const { send, state } = chat();
    expect(reply(send('عندي شقة للبيع في المنشية ب ٢ مليون'))).toContain('المساحة كام متر؟');
    send('1200');
    expect(state()).toMatchObject({ facts: { sizeM2: 1200, price: 2_000_000 } });
    expect(reply(send('٣'))).toContain('في الدور الكام؟');
    send('الرابع');
    expect(state()).toMatchObject({ facts: { rooms: 3, floor: 4 } });
  });

  it('reads a phone typed alone while the price is asked as the owner phone, not a price', () => {
    const { send, state } = chat();
    expect(reply(send('عندي شقة للبيع في المنشية'))).toContain('السعر المطلوب كام؟');
    send('٠١٠٩٩٩٩٠٠٨٥');
    expect(state()).toMatchObject({ facts: { ownerPhone: OWNER_PHONE } });
    expect(state()).not.toMatchObject({ facts: { price: expect.anything() } });
  });

  it('after one no, an owner with several listings is not asked about each by phone', () => {
    const a: DupeRow = { ...sameFlat, listingId: 'a', areaId: 'elsewhere', ownerKeys: [OWNER_PHONE] };
    const b: DupeRow = { ...a, listingId: 'b' };
    const { send } = chat([a, b]);
    send(FULL);
    expect(payload(send(`رقم المالك ${OWNER_PHONE}`))).toMatchObject({ step: 'dupAsked', listingId: 'a' });
    expect(payload(send('لا'))).toMatchObject({ step: 'dupNo' });
    expect(payload(send('السعر ٢٫١ مليون'))).toMatchObject({ step: 'summarized' });
  });

  it('leaves a search question with an add phrase and a question mark to slice 1', () => {
    expect(intake({ kind: 'none' }, 'عندي شقة ٣ أوض في المنشية؟', { messageId: 'q', areas, dupes: [], realtorPhone: REALTOR_PHONE, appUrl: null, attachment: null })).toEqual({ kind: 'pass' });
  });
});

describe('photos and pins in the draft', () => {
  const PHOTO = { id: 'media-1', kind: 'PHOTO' as const };
  const stored = { stored: { outcome: 'stored' as const, media: PHOTO } };

  it('keeps a photo sent with "لا" to "same one?" on the card, and publishes it', () => {
    const { send, state } = chat([sameFlat]);
    send(FULL);
    expect(payload(send(`رقم المالك ${OWNER_PHONE}`))).toMatchObject({ step: 'dupAsked' });
    const no = send('لا', undefined, stored);
    expect(payload(no)).toMatchObject({ step: 'dupNo', media: [PHOTO] });
    expect(reply(no)).toContain('• الصور: 1');
    expect(send('تمام')).toMatchObject({ kind: 'publish', media: [PHOTO] });
    expect(state()).toMatchObject({ kind: 'summary', media: [PHOTO] });
  });

  it('never cancels or answers a lone value from a caption, and a pin is facts', () => {
    const { send, state } = chat();
    send('عندي شقة للبيع في المنشية');
    expect(payload(send('الغي', undefined, stored))).toMatchObject({ step: 'facts', media: [PHOTO] });
    expect(payload(send('', undefined, { pin: { latitude: 31.1, longitude: 30.6 } }))).toMatchObject({ step: 'facts', delta: { latitude: 31.1, longitude: 30.6 } });
    expect(state()).toMatchObject({ kind: 'collecting', media: [PHOTO], facts: { latitude: 31.1, longitude: 30.6 } });
  });
});

describe('photos racing in', () => {
  const opener = (messageId: string, at: string, more: Partial<RealtorIntake>): IntakeEvent => ({
    occurredAt: at,
    payload: { v: 1, messageId, draftId: messageId, step: 'opened', delta: {}, ...more },
  });
  const photo = (id: string) => [{ id, kind: 'PHOTO' as const }];

  it('folds an album whose photos each opened a draft into one, with every photo', () => {
    const events = [
      opener('wamid.a', '2026-12-16T09:00:00.000Z', { media: photo('m-a') }),
      opener('wamid.b', '2026-12-16T09:00:00.000Z', { media: photo('m-b') }),
      opener('wamid.c', '2026-12-16T09:00:01.000Z', { media: photo('m-c') }),
      // A later step of the second opener's draft still lands in the one draft.
      { occurredAt: '2026-12-16T09:00:05.000Z', payload: { v: 1, messageId: 'wamid.d', draftId: 'wamid.b', step: 'facts', delta: { sizeM2: 120 } } as RealtorIntake },
    ];
    expect(foldDraft(events, NOW)).toMatchObject({ kind: 'collecting', draftId: 'wamid.a', facts: { sizeM2: 120 }, media: [...photo('m-a'), ...photo('m-b'), ...photo('m-c')] });
  });

  it('starts a new flat for a text opener with facts after a draft with facts, and joins a photo-only draft', () => {
    const facts = (messageId: string, at: string, sizeM2: number) => opener(messageId, at, { delta: { propertyType: 'APARTMENT', sizeM2 } });
    expect(foldDraft([facts('wamid.a', '2026-12-16T09:00:00Z', 100), facts('wamid.b', '2026-12-16T09:05:00Z', 200)], NOW)).toMatchObject({ draftId: 'wamid.b', facts: { sizeM2: 200 } });
    const joined = foldDraft([opener('wamid.a', '2026-12-16T09:00:00Z', { media: photo('m-a') }), facts('wamid.b', '2026-12-16T09:01:00Z', 200)], NOW);
    expect(joined).toMatchObject({ draftId: 'wamid.a', facts: { sizeM2: 200 }, media: photo('m-a') });
  });

  it('never joins a photo to a draft idle for 7 days', () => {
    const old = opener('wamid.a', '2026-12-01T09:00:00Z', { delta: { sizeM2: 100 } });
    expect(foldDraft([old, opener('wamid.b', '2026-12-16T09:00:00Z', { media: photo('m-b') })], NOW)).toMatchObject({ draftId: 'wamid.b', facts: {} });
  });
});

describe('foldDraft', () => {
  const step = (messageId: string, draftId: string, kind: RealtorIntake['step'], at: string, delta = {}): IntakeEvent => ({
    occurredAt: at,
    payload: { v: 1, messageId, draftId, step: kind, delta },
  });

  it('folds by the time WhatsApp says each was sent, not the order they arrived in', () => {
    const events = [step('m2', 'm1', 'facts', '2026-12-16T09:02:00Z', { price: 2 }), step('m1', 'm1', 'opened', '2026-12-16T09:01:00Z', { rooms: 3 })];
    expect(foldDraft(events, NOW)).toMatchObject({ kind: 'collecting', facts: { rooms: 3, price: 2 } });
  });

  it('folds the opener first when a facts message has the same second and a lower id', () => {
    const events = [step('a', 'z', 'facts', '2026-12-16T09:01:00Z', { price: 2 }), step('z', 'z', 'opened', '2026-12-16T09:01:00Z', { rooms: 3 })];
    expect(foldDraft(events, NOW)).toMatchObject({ kind: 'collecting', facts: { rooms: 3, price: 2 } });
  });

  it('ignores a step of a draft that is not the open one, and closes a draft idle for 7 days', () => {
    const events = [step('m1', 'm1', 'opened', '2026-12-16T09:01:00Z'), step('x', 'old', 'facts', '2026-12-16T09:02:00Z', { price: 9 })];
    expect(foldDraft(events, NOW)).toMatchObject({ kind: 'collecting', facts: {} });
    expect(foldDraft(events, new Date(Date.parse('2026-12-16T09:01:00Z') + DRAFT_IDLE_MS + 1))).toEqual({ kind: 'none' });
  });
});
