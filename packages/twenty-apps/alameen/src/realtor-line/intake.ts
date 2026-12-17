// A realtor adding a flat on the line over several messages (B18 slice 2, #90). Pure. The draft is no row: it is
// the fold of the realtor's own realtor.intake events, one per message, so two webhooks racing can't lose a fact
// (no row is ever updated). Each message is one step: none → collecting → (confirmDup) → summary → published, or
// cancelled or duplicate at any open stage.
import { createHash } from 'node:crypto';

import { normalize } from 'src/groups/rules';
import { money } from 'src/realtor-line/answer';
import { type AreaRef, parseQuestion } from 'src/realtor-line/ask';
import { type DupeRow, findDupe } from 'src/realtor-line/dupes';
import { type DraftMedia, type Stored } from 'src/realtor-line/media';
import { type AskedFact, type DraftFacts, extractFacts, loneAnswer, missingFacts, QUESTION } from 'src/realtor-line/facts';
import { PROPERTY_TYPES } from 'src/fields/property-types';
import { FINISHINGS, LICENCE_STATUSES } from 'src/objects/property.object';

export type IntakeStep = 'opened' | 'facts' | 'dupAsked' | 'dupNo' | 'summarized' | 'cancelled' | 'duplicate' | 'published';

// One message's step. draftId is the WhatsApp id of the message that opened the draft, so the opener is the event
// whose draftId is its own messageId. delta holds the facts this message added, never the raw text.
export type RealtorIntake = {
  v: 1;
  messageId: string;
  draftId: string;
  step: IntakeStep;
  delta: DraftFacts;
  // Slice 3: the photo or video this message stored, by Media id.
  media?: DraftMedia[];
  // Slice 4: the message was a voice note, read as its transcript.
  voice?: true;
  // Slice 5: the WhatsApp number he wrote from (his own, never an owner's), so a nudge goes back to that chat.
  wa?: string;
  // The facts' hash on the summary card this step sent.
  shownKey?: string;
  // dupAsked: the listing asked about; dupNo: the one the realtor said it is not; duplicate and published: the listing.
  listingId?: string;
};
export type IntakeEvent = { occurredAt: string; payload: RealtorIntake };

type Open = { draftId: string; facts: DraftFacts; rejected: string[]; media: DraftMedia[] };
export type DraftState =
  | { kind: 'none' }
  | ({ kind: 'collecting' } & Open)
  | ({ kind: 'confirmDup'; listingId: string } & Open)
  | ({ kind: 'summary'; shownKey: string } & Open);

export const DRAFT_IDLE_MS = 7 * 86_400_000;

export const mergeFacts = (facts: DraftFacts, delta: DraftFacts): DraftFacts => ({
  ...facts,
  ...Object.fromEntries(Object.entries(delta).filter(([, value]) => value !== undefined && value !== null)),
});

// What the summary card showed, so "تمام" publishes only the facts and files the realtor read.
export const cardKey = (facts: DraftFacts, media: readonly DraftMedia[]) =>
  createHash('sha256')
    .update(JSON.stringify(Object.entries(facts).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b))))
    .update(media.length ? JSON.stringify(media.map((file) => file.id).sort()) : '')
    .digest('hex')
    .slice(0, 16);

const addMedia = (media: readonly DraftMedia[], added: readonly DraftMedia[] = []) => [...media, ...added.filter((file) => !media.some((had) => had.id === file.id))];

const PIN_FACTS = new Set(['latitude', 'longitude']);
const onlyPin = (facts: DraftFacts) => Object.keys(facts).every((key) => PIN_FACTS.has(key));

// A photo album or a pin opens a draft in each of its webhooks when they race (Meta posts every message alone,
// nothing orders them per realtor). An opener joins the open draft instead of replacing it when either side is
// only files or a pin so far, so no photo is lost; an opener with facts after a draft with facts is a new flat.
const joins = (opener: RealtorIntake, open: Open) =>
  ((opener.media?.length ?? 0) > 0 || opener.delta.latitude !== undefined) && onlyPin(opener.delta) ? true : onlyPin(open.facts);

// The realtor's draft now: his intake events in the order he sent them (WhatsApp's timestamp, then message id).
export const foldDraft = (events: readonly IntakeEvent[], now: Date): DraftState => {
  // Same second: the opener first, so a facts message whose id sorts before it still folds in.
  const opener = (event: IntakeEvent) => (event.payload.draftId === event.payload.messageId ? 0 : 1);
  const ordered = [...events].sort(
    (a, b) => a.occurredAt.localeCompare(b.occurredAt) || opener(a) - opener(b) || a.payload.messageId.localeCompare(b.payload.messageId),
  );
  let state: DraftState = { kind: 'none' };
  // The open draft's id, and the ids of openers folded into it (see joins).
  let ids = new Set<string>();
  let lastAt = 0;
  for (const { occurredAt, payload } of ordered) {
    let open: Open;
    const current = state.kind === 'none' ? null : { draftId: state.draftId, facts: state.facts, rejected: state.rejected, media: state.media };
    const live = current !== null && Date.parse(occurredAt) - lastAt <= DRAFT_IDLE_MS;
    if (payload.draftId === payload.messageId) {
      if (live && joins(payload, current)) {
        open = current;
        ids.add(payload.draftId);
      } else {
        open = { draftId: payload.draftId, facts: {}, rejected: [], media: [] };
        ids = new Set([payload.draftId]);
      }
    } else if (current !== null && ids.has(payload.draftId)) open = current;
    else continue;
    open = { ...open, facts: mergeFacts(open.facts, payload.delta), media: addMedia(open.media, payload.media) };
    lastAt = Date.parse(occurredAt);
    switch (payload.step) {
      case 'opened':
      case 'facts':
        state = { kind: 'collecting', ...open };
        break;
      case 'dupAsked':
        state = { kind: 'confirmDup', listingId: payload.listingId ?? '', ...open };
        break;
      case 'dupNo':
      case 'summarized':
        if (payload.step === 'dupNo' && payload.listingId) open.rejected = [...open.rejected, payload.listingId];
        state = { kind: 'summary', shownKey: payload.shownKey ?? '', ...open };
        break;
      default:
        state = { kind: 'none' };
    }
  }
  return state.kind !== 'none' && now.getTime() - lastAt > DRAFT_IDLE_MS ? { kind: 'none' } : state;
};

// --- Phrases --------------------------------------------------------------------------------------------------

const clean = (raw: string) => ` ${normalize(raw.slice(0, 1000).replace(/[؟?!،,؛:.\n]/g, ' '))} `;
const word = (text: string, forms: readonly string[]) => forms.some((form) => text.includes(` ${normalize(form)} `));
const firstWord = (text: string, forms: readonly string[]) => forms.map(normalize).includes(text.trim().split(' ')[0]);

// Only an explicit add opens a draft: a bare "عندي" or "ضيف", or a flat described with no add phrase, is slice 1's
// search.
const HAVE = /(?:^| )(?:عندي|معايا|معاي|معي) (?:عرض|شقه|بيت|فيلا|دوبلكس|روف|ارض|محل|عماره|مصنع)(?= |$)/;
const ADD = ['ضيف شقه', 'ضيف عرض', 'ضيف بيت', 'ضيف ارض', 'ضيف محل', 'ضيفلي', 'عايز اضيف', 'عاوز اضيف', 'عايزه اضيف', 'هضيف', 'اضافه عرض', 'عرض جديد', 'سجل عرض', 'سجل شقه'];
export const isAddPhrase = (raw: string) => {
  const text = clean(raw);
  return HAVE.test(text) || word(text, ADD);
};

// With a draft open a message is facts, unless it is plainly a question: about his own listings or a street's
// price, or a search or wishes question ending in a question mark.
export const isStrongAsk = (raw: string, areas: readonly AreaRef[]) => {
  const kind = parseQuestion(raw, areas).kind;
  return kind === 'mine' || kind === 'price' || ((kind === 'listings' || kind === 'wishes') && /[?؟]\s*$/.test(raw));
};

const CANCEL = ['الغي', 'الغاء', 'الغيه', 'الغيها', 'لغي', 'كنسل'];
const YES = ['ايوه', 'ايوا', 'اه', 'نعم', 'هي', 'هيا', 'صح', 'بالظبط'];
const NO = ['لا', 'لاء', 'لاا'];
const NOT_IT = ['مش هي', 'مش هيا', 'دي غيرها', 'دي تانيه'];
const CONFIRM = ['تمام', 'تمم', 'انشر', 'نزله', 'نزلها', 'اوكي', 'ok', 'موافق'];

// --- Replies --------------------------------------------------------------------------------------------------

const TYPE_LABEL = new Map<string, string>(PROPERTY_TYPES.map(([key, label]) => [key, label]));
const FINISHING_LABEL = new Map<string, string>(FINISHINGS.map(([key, label]) => [key, label]));
const PAPERS_LABEL = new Map<string, string>(LICENCE_STATUSES.map(([key, label]) => [key, label]));

const areaName = (areas: readonly AreaRef[], id: string | null | undefined) => areas.find((area) => area.id === id)?.name ?? null;

// "شقة · المنشية · 120 م²", from typed facts only: the listing's name and every card.
export const listingName = (facts: { propertyType?: string | null; areaId?: string | null; sizeM2?: number | null }, areas: readonly AreaRef[]) =>
  [TYPE_LABEL.get(facts.propertyType ?? '') ?? 'عقار', areaName(areas, facts.areaId), facts.sizeM2 ? `${facts.sizeM2} م²` : null].filter(Boolean).join(' · ');

// One line per fact, the owner's as "متسجل" only: no reply ever carries an owner's name or phone.
const factLines = (facts: DraftFacts, areas: readonly AreaRef[]): string[] =>
  [
    facts.propertyType ? TYPE_LABEL.get(facts.propertyType) : null,
    facts.dealType ? (facts.dealType === 'RENT' ? 'للإيجار' : 'للبيع') : null,
    facts.areaId ? `المنطقة: ${areaName(areas, facts.areaId) ?? '؟'}` : null,
    facts.street ? `الشارع: ${facts.street}` : null,
    facts.sizeM2 ? `المساحة: ${facts.sizeM2} م²` : null,
    facts.rooms !== undefined ? `الأوض: ${facts.rooms}` : null,
    facts.floor !== undefined ? `الدور: ${facts.floor === 0 ? 'أرضي' : facts.floor}` : null,
    facts.finishing ? `التشطيب: ${FINISHING_LABEL.get(facts.finishing)}` : null,
    facts.papers ? `الورق: ${PAPERS_LABEL.get(facts.papers)}` : null,
    facts.price ? `السعر: ${money(facts.price)}${facts.dealType === 'RENT' ? ' في الشهر' : ''}` : null,
    facts.ownerName ? 'اسم المالك: متسجل' : null,
    facts.ownerPhone ? 'رقم المالك: متسجل' : null,
    facts.latitude !== undefined && facts.longitude !== undefined ? 'الموقع: متسجل على الخريطة' : null,
  ].flatMap((line) => (line ? [`• ${line}`] : []));

// "• الصور: 5", "• الفيديو: 1": counts only; the files themselves stay internal.
const mediaLines = (media: readonly DraftMedia[]): string[] => {
  const photos = media.filter((file) => file.kind === 'PHOTO').length;
  const videos = media.length - photos;
  return [photos ? `• الصور: ${photos}` : null, videos ? `• الفيديو: ${videos}` : null].flatMap((line) => (line ? [line] : []));
};

export const summaryCard = (facts: DraftFacts, areas: readonly AreaRef[], media: readonly DraftMedia[] = []) =>
  ['ملخص العرض:', ...factLines(facts, areas), ...mediaLines(media), 'لو كله صح ابعت "تمام". عايز تعدل حاجة؟ ابعتها. ولو مش عايزه ابعت "الغي".'].join('\n');

const link = (appUrl: string | null, listingId: string) => (appUrl ? `\n  ${appUrl}/object/listing/${listingId}` : '');

// The listing a "same one?" names, as slice 1's listings tool would show it: type · area · size · price · link. No owner.
export const dupeCard = (row: DupeRow, areas: readonly AreaRef[], appUrl: string | null) =>
  `• ${listingName(row, areas)}: ${money(row.price)}${link(appUrl, row.listingId)}`;

export const publishedReply = (facts: DraftFacts, areas: readonly AreaRef[], appUrl: string | null, listingId: string) =>
  `نزلت العرض: ${listingName(facts, areas)}${link(appUrl, listingId)}`;
export const GONE_REPLY = 'العرض ده اتمسح من السيستم قبل ما ينزل. ابعته تاني من الأول.';

// --- The step -------------------------------------------------------------------------------------------------

export type IntakeContext = {
  messageId: string;
  areas: readonly AreaRef[];
  // Open listings to check a complete draft against; read only when the realtor is adding.
  dupes: readonly DupeRow[];
  // The sender's own phone key: an owner phone equal to it is refused.
  realtorPhone: string | null;
  appUrl: string | null;
  // Slice 3: what the message carried besides text, already handled at the boundary (src/realtor-line/line.ts): a
  // pin's coordinates, and the outcome of storing a photo or video. null for a plain text.
  attachment: { pin: { latitude: number; longitude: number } } | { stored: Stored } | null;
};

export type IntakeMove =
  // Not an intake message: slice 1 answers it as a question.
  | { kind: 'pass' }
  | { kind: 'step'; payload: RealtorIntake; reply: string }
  // "تمام" on the card the realtor read: publish these facts and files, then record the step and reply.
  | { kind: 'publish'; draftId: string; facts: DraftFacts; media: DraftMedia[] };

const step = (ctx: IntakeContext, draftId: string, kind: IntakeStep, delta: DraftFacts, reply: string, more: Partial<RealtorIntake> = {}): IntakeMove => ({
  kind: 'step',
  payload: { v: 1, messageId: ctx.messageId, draftId, step: kind, delta, ...more },
  reply,
});

const QUESTION_PREFIX = 'فاضل: ';

// Facts merged: the next missing question, else the dupe check, else the summary card.
const advance = (ctx: IntakeContext, open: Open, delta: DraftFacts, incomplete: 'opened' | 'facts', note: string | null): IntakeMove => {
  const facts = mergeFacts(open.facts, delta);
  const added = addedMedia(ctx);
  const media = addMedia(open.media, added);
  const more = added.length ? { media: added } : {};
  const missing = missingFacts(facts);
  const lead = note ? `${note}\n` : '';
  if (missing.length) {
    const got = [...factLines(delta, ctx.areas), ...added.map((file) => (file.kind === 'PHOTO' ? '• صورة' : '• فيديو'))];
    const heard = got.length ? `تمام، سجلت:\n${got.join('\n')}` : Object.keys(open.facts).length ? 'مفهمتش جديد في الرسالة دي.' : 'تمام، هنضيف عرض جديد.';
    return step(ctx, open.draftId, incomplete, delta, `${lead}${heard}\n${QUESTION_PREFIX}${QUESTION[missing[0] as AskedFact]}`, more);
  }
  const dupe = findDupe(ctx.dupes, facts, open.rejected);
  if (dupe) {
    return step(ctx, open.draftId, 'dupAsked', delta, `${lead}هي دي نفس الشقة؟\n${dupeCard(dupe, ctx.areas, ctx.appUrl)}\nرد بـ "أيوه" أو "لا".`, {
      ...more,
      listingId: dupe.listingId,
    });
  }
  return step(ctx, open.draftId, 'summarized', delta, `${lead}${summaryCard(facts, ctx.areas, media)}`, { ...more, shownKey: cardKey(facts, media) });
};

const addedMedia = (ctx: IntakeContext): DraftMedia[] =>
  ctx.attachment && 'stored' in ctx.attachment && ctx.attachment.stored.outcome === 'stored' ? [ctx.attachment.stored.media] : [];

// Said before the reply when a photo or video did not make it into the draft.
const attachmentNote = (ctx: IntakeContext): string | null => {
  if (!ctx.attachment || !('stored' in ctx.attachment)) return null;
  if (ctx.attachment.stored.outcome === 'duplicate') return 'الملف ده عندنا قبل كده، مش هضيفه تاني.';
  return ctx.attachment.stored.outcome === 'failed' ? 'الملف موصلنيش، ابعته تاني.' : null;
};

// A pin's coordinates as facts; a later pin replaces an earlier one.
const pinFacts = (ctx: IntakeContext): DraftFacts => (ctx.attachment && 'pin' in ctx.attachment ? { ...ctx.attachment.pin } : {});

const joinNotes = (...notes: (string | null)[]) => notes.filter(Boolean).join('\n') || null;

export const intake = (state: DraftState, text: string, ctx: IntakeContext): IntakeMove => {
  // A photo, video or pin is always intake: with no draft open it opens one, whatever its caption says.
  const carried = ctx.attachment !== null;
  if (state.kind === 'none') {
    if (!carried && (!isAddPhrase(text) || (/[?؟]\s*$/.test(text) && isStrongAsk(text, ctx.areas)))) return { kind: 'pass' };
    const { delta, note } = ownFacts(text, ctx);
    return advance(ctx, { draftId: ctx.messageId, facts: {}, rejected: [], media: [] }, { ...delta, ...pinFacts(ctx) }, 'opened', joinNotes(attachmentNote(ctx), note));
  }
  if (!carried && isStrongAsk(text, ctx.areas)) return { kind: 'pass' };
  const t = clean(text);
  const open: Open = { draftId: state.draftId, facts: state.facts, rejected: state.rejected, media: state.media };
  if (!carried && word(t, CANCEL)) return step(ctx, open.draftId, 'cancelled', {}, 'تمام، لغيت العرض ده.');
  // A lone value answers the question just asked, before the general rules read "1200" as a price.
  const lone = state.kind === 'collecting' && !carried ? loneAnswer(missingFacts(open.facts)[0], text) : null;
  const own = lone ? { delta: lone, note: null } : ownFacts(text, ctx);
  const delta = { ...own.delta, ...pinFacts(ctx) };
  const note = joinNotes(attachmentNote(ctx), own.note);
  const merged = mergeFacts(open.facts, delta);

  if (state.kind === 'confirmDup') {
    if (firstWord(t, NO) || word(t, NOT_IT)) {
      const added = addedMedia(ctx);
      const media = addMedia(open.media, added);
      return step(ctx, open.draftId, 'dupNo', delta, summaryCard(merged, ctx.areas, media), {
        ...(added.length ? { media: added } : {}),
        shownKey: cardKey(merged, media),
        listingId: state.listingId,
      });
    }
    if (firstWord(t, YES)) {
      const row = ctx.dupes.find((dupe) => dupe.listingId === state.listingId);
      const card = row ? `\n${dupeCard(row, ctx.areas, ctx.appUrl)}` : '';
      return step(ctx, open.draftId, 'duplicate', {}, `تمام، العرض ده عندنا بالفعل ومش هضيفه تاني.${card}`, { listingId: state.listingId });
    }
  }
  if (state.kind === 'summary' && !Object.keys(delta).length && !carried) {
    if (word(t, CONFIRM) && cardKey(state.facts, state.media) === state.shownKey) return { kind: 'publish', draftId: open.draftId, facts: state.facts, media: state.media };
    // Facts that changed since the card, or no answer: the card again, for what is folded now.
    return step(ctx, open.draftId, 'summarized', {}, summaryCard(state.facts, ctx.areas, state.media), { shownKey: cardKey(state.facts, state.media) });
  }
  return advance(ctx, open, delta, 'facts', note);
};

// The message's facts, without an owner phone that is the realtor's own.
const ownFacts = (text: string, ctx: IntakeContext): { delta: DraftFacts; note: string | null } => {
  const { ownerPhone, ...rest } = extractFacts(text, ctx.areas);
  if (ownerPhone && ownerPhone === ctx.realtorPhone) return { delta: rest, note: 'ده رقمك إنت. محتاج رقم المالك نفسه.' };
  return { delta: ownerPhone ? { ...rest, ownerPhone } : rest, note: null };
};
