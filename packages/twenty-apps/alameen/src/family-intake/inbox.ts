import { type Candidate, type Evidence, type FamilyFacts, type FamilyItem } from 'src/family-intake/contract';
import { missingTypeFacts } from 'src/fields/type-facts';
import { uid } from 'src/ids';
import { type createApi, egpAmount, type Money } from 'src/jobs/api';
import { extractFacts, loneAnswer, QUESTION } from 'src/realtor-line/facts';

export type Api = Pick<ReturnType<typeof createApi>, 'readAll' | 'readWhereIn' | 'createMany' | 'updateByValue'>;
type Message = Omit<Evidence, 'url' | 'at'> & { conversationId: string; mediaId?: string; listingIds: string[] };
type Event = { subjectId: string; occurredAt: string; payload: Message };
type Listing = {
  id: string; updatedAt: string; name: string; askingPrice: Money;
  property: { propertyType: string; id: string; updatedAt: string; floor: number | null; sizeM2: number | null; deletedAt: string | null };
};
type FileRef = { fileId: string; url: string };
type Media = {
  id: string; updatedAt: string; listingId: string | null; propertyId: string | null; kind: string;
  file: FileRef[] | null; thumbnail: FileRef[] | null;
};
export type Mark = { id: string; name: string; version: string };
export type Review = {
  item: FamilyItem;
  listings: Listing[];
  media: Media[];
  brokerId?: string;
  marks: Map<string, Mark[]>;
};

const intakeType = 'APARTMENT';
const questions = { floor: 'الشقة في الدور الكام؟', price: QUESTION.price, sizeM2: QUESTION.sizeM2 };
const missing = (facts: FamilyFacts): keyof FamilyFacts | undefined => {
  if (missingTypeFacts(intakeType, facts).includes('floor')) return 'floor';
  return (['sizeM2', 'price'] as const).find((field) => facts[field] === null);
};

const propose = (evidence: Evidence[], candidates: Candidate[], baseline?: FamilyFacts) => {
  const proposed: FamilyFacts = { floor: null, sizeM2: null, price: null, ...baseline };
  let broker: { floor: number; messageId: string } | undefined;
  for (const message of evidence) {
    if (!message.text || candidates.some((candidate) => candidate.name === message.text.trim())) continue;
    const facts = extractFacts(message.text, []);
    if (message.source === 'broker') {
      const floor = facts.floor ?? loneAnswer('floor', message.text)?.floor;
      if (floor !== undefined && floor <= 60) broker = { floor, messageId: message.messageId };
      continue;
    }
    const reply = message.kind === 'text' ? loneAnswer(missing(proposed), message.text) : null;
    for (const field of ['price', 'sizeM2', 'floor'] as const) {
      proposed[field] = facts[field] ?? reply?.[field] ?? proposed[field];
    }
  }
  const field = missing(proposed);
  const question = candidates.length > 1 ? 'تقصد أنهي شقة؟' : field ? questions[field] : null;
  return { proposed, broker, question };
};

export const logKey = (id: string, action: 'confirm' | 'authorize' | 'conflict') => `family.${action}.${id}`;

const assemble = (id: string, events: Event[], listings: Map<string, Listing>, media: Map<string, Media>, marks: Map<string, Mark[]>): Review[] => {
  const family = events.map(({ payload }) => payload).filter((message) => message.source === 'dad');
  const dad = family[family.length - 1];
  if (!dad?.conversationId || events.some(({ payload }) => payload.conversationId !== dad.conversationId)) return [];
  const readMark = (action: 'confirm' | 'conflict') => JSON.parse(marks.get(logKey(id, action))?.[0].version ?? 'null');
  const confirmation = readMark('confirm');
  const saved = confirmation?.status === 'confirmed';
  const linked = family.flatMap((payload) => {
    const row = payload.mediaId && media.get(payload.mediaId);
    return row && row.listingId ? [row.listingId] : [];
  });
  const ids = [...new Set(dad.listingIds)].filter((listingId) =>
    linked.every((id) => id === listingId) &&
    (!saved || listingId === confirmation.listingId) && family.every((message) => message.listingIds.includes(listingId)),
  );
  const candidates: Candidate[] = [];
  const records: Listing[] = [];
  for (const listingId of ids) {
    const listing = listings.get(listingId);
    if (listing?.property?.propertyType !== intakeType || listing.property.deletedAt || (listing.askingPrice?.amountMicros != null && listing.askingPrice.currencyCode !== 'EGP')) return [];
    if (saved && listing.property.id !== confirmation.propertyId) return [];
    const { floor, sizeM2 } = listing.property;
    records.push(listing);
    candidates.push({ listingId, propertyId: listing.property.id, name: listing.name, current: { floor, sizeM2, price: egpAmount(listing.askingPrice) } });
  }
  if (!candidates.length) return [];
  const evidence: Evidence[] = [];
  const relevant: Evidence[] = [];
  const attachments = new Map<string, Media>();
  for (const { occurredAt, payload } of events) {
    const { source, sender, kind, messageId, text, mediaId } = payload;
    let applies = source === 'dad' || (ids.length === 1 && payload.listingIds.includes(ids[0]));
    let url: string | null = null;
    if (kind !== 'text') {
      const row = mediaId && media.get(mediaId);
      if (!row || !row.file?.[0] || row.kind !== (kind === 'voice' ? 'VOICE_NOTE' : 'PHOTO')) return [];
      if ((row.listingId || row.propertyId) && !candidates.some((c) => c.listingId === row.listingId && c.propertyId === row.propertyId)) {
        if (source === 'dad') return [];
        applies = false;
      }
      if (source === 'dad') attachments.set(row.id, row);
      if (applies) url = (kind === 'photo' && row.thumbnail?.[0]?.url) || row.file[0].url;
    }
    const message = { source, sender, kind, messageId, text, at: occurredAt, url };
    evidence.push(message);
    if (applies) relevant.push(message);
  }
  const files = [...attachments.values()];
  const attachmentsOnly = saved && files.some((row) => !row.listingId);
  const confirmed = saved && !attachmentsOnly;
  const current = candidates.length === 1 ? candidates[0].current : undefined;
  const { proposed, broker, question } = propose(relevant, candidates, saved ? confirmation.baseline : current);
  const answer = readMark('conflict');
  const status = answer?.messageId === broker?.messageId && ['deferred', 'accepted', 'rejected'].includes(answer?.status) ? answer.status : undefined;
  const conflict = broker && (status || broker.floor !== (saved ? candidates[0].current.floor : proposed.floor))
    ? { floor: broker.floor, status: status ?? 'pending' } : null;
  const logs = marks.get(logKey(id, 'authorize')) ?? [];
  const authorized = logs.some(({ version }) => {
    const log = JSON.parse(version);
    return log?.text === question && log?.recipient === dad.sender && JSON.stringify(log?.listingIds) === JSON.stringify(ids);
  });
  const version = uid(JSON.stringify([events, records, files.map((m) => [m.id, m.updatedAt, m.file?.[0].fileId]),
    confirmation, answer, logs.map((mark) => mark.version).sort()]));
  const item = {
    id, version, candidates, evidence, attachmentsOnly, proposed: attachmentsOnly ? candidates[0].current : proposed, confirmed, conflict,
    question: !saved && question ? { recipient: dad.sender, text: question, authorized } : null,
  };
  return [{ item, listings: records, media: files, brokerId: broker?.messageId, marks }];
};

export const inbox = async (api: Api): Promise<Review[]> => {
  const events = await api.readAll<Event>('opsEvents', 'subjectId occurredAt payload',
    '{ eventType: { eq: "family.intake" } module: { eq: "family" } version: { eq: 1 } subjectObject: { eq: "conversation" } }');
  const threads = new Map<string, Map<string, Event>>();
  const owners = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const event of events.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))) {
    const { subjectId, payload } = event;
    if (!subjectId || !payload?.messageId || !Array.isArray(payload.listingIds)) continue;
    const thread = threads.get(subjectId) ?? new Map<string, Event>();
    const previous = thread.get(payload.messageId);
    if (previous && previous.payload.conversationId !== payload.conversationId) ambiguous.add(subjectId);
    if (payload.mediaId) {
      const owner = owners.get(payload.mediaId);
      if (owner && owner !== subjectId) {
        ambiguous.add(owner);
        ambiguous.add(subjectId);
      }
      owners.set(payload.mediaId, subjectId);
    }
    if (!previous) thread.set(payload.messageId, event);
    threads.set(subjectId, thread);
  }
  for (const id of ambiguous) threads.delete(id);
  const messages = [...threads.values()].flatMap((thread) => [...thread.values()].map((event) => event.payload));
  const [listings, media, marks] = await Promise.all([
    api.readWhereIn<Listing>('listings', 'id updatedAt name askingPrice { currencyCode amountMicros } property { propertyType id updatedAt floor sizeM2 deletedAt }',
      'id', [...new Set(messages.flatMap((message) => message.listingIds))]),
    api.readWhereIn<Media>('medias', 'id updatedAt kind listingId propertyId file { fileId url } thumbnail { fileId url }',
      'id', messages.flatMap((message) => message.mediaId ? [message.mediaId] : []), 'visibility: { eq: INTERNAL } stage: { eq: RAW }'),
    api.readWhereIn<Mark>('decisionMarks', 'id name version', 'name',
      [...threads.keys()].flatMap((id) => [logKey(id, 'confirm'), logKey(id, 'authorize'), logKey(id, 'conflict')])),
  ]);
  const byListing = new Map(listings.map((row) => [row.id, row]));
  const byMedia = new Map(media.map((row) => [row.id, row]));
  const byName = new Map<string, Mark[]>();
  for (const mark of marks) {
    const rows = byName.get(mark.name) ?? [];
    rows.push(mark);
    byName.set(mark.name, rows);
  }
  return [...threads].flatMap(([id, thread]) => assemble(id, [...thread.values()], byListing, byMedia, byName));
};
