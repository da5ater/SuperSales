// One signed webhook body on the realtor line (B18, #90), after the route checked Meta's signature. Per message
// (a voice note heard as text first): our number → a realtor of ours → his draft (the fold of his intake events) → an intake step, or else a
// question for one read-only tool → the event → the send. Event ids come from WhatsApp's message id, so a webhook
// retry creates no row and sends nothing: at most one reply per message, and a send that fails is logged, not retried.
import { eventsOf, type OpsEventRow } from 'src/command-center/emit';
import { realtor as realtorModule } from 'src/command-center/modules/realtor.module';
import { egpAmount, type Money } from 'src/jobs/api';
import { phoneKey } from 'src/jobs/phone';
import { answerText } from 'src/realtor-line/answer';
import { parseQuestion } from 'src/realtor-line/ask';
import { readDupeIndex } from 'src/realtor-line/dupes';
import { foldDraft, GONE_REPLY, intake, type IntakeContext, type IntakeEvent, isAddPhrase, publishedReply, type RealtorIntake } from 'src/realtor-line/intake';
import { type MediaApi, storeMedia, type Stored } from 'src/realtor-line/media';
import { publishDraft, type PublishApi } from 'src/realtor-line/publish';
import { findRealtor, type Realtor } from 'src/realtor-line/realtor';
import { type Area, AREA_FIELDS, type ReadApi, runTool } from 'src/realtor-line/tools';
import { hear, heardLine, VOICE_FAILED_REPLY, VOICE_OFF_REPLY, voiceServiceOf } from 'src/realtor-line/voice';
import { graphBase, type Inbound, parseInbound, sendText } from 'src/realtor-line/whatsapp';

export type Env = Readonly<Record<string, string | undefined>>;

export type LineDeps = {
  api: ReadApi & PublishApi & MediaApi;
  // Writes one event; returns rows created (0: it was written before).
  record: (row: OpsEventRow) => Promise<number>;
  fetch: typeof fetch;
  env: Env;
  now: Date;
};

export type LineResult = { ok: boolean; answered: number; skipped: number };

const realtorEvent = eventsOf(realtorModule);

export const appUrl = (env: Env) => {
  const value = env.APP_URL?.trim().replace(/\/+$/, '');
  return value && /^https?:\/\//.test(value) ? value : null;
};
const PHONE_LIKE = /[+\d٠-٩][\d٠-٩ -]{7,}[\d٠-٩]/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// This realtor's intake events only: filtered on his id (a UUID) and the type, never on a date (Twenty 2.9's
// DATE_TIME eq bug). A realtor's drafts are a few rows a day, so all of them are read.
const intakeEvents = async (api: ReadApi, realtor: Realtor): Promise<IntakeEvent[]> =>
  UUID.test(realtor.personId)
    ? api.readAll<IntakeEvent>('opsEvents', 'occurredAt payload', `{ eventType: { eq: "realtor.intake" }, subjectId: { eq: ${JSON.stringify(realtor.personId)} } }`)
    : [];

// The intake side of one message, or 'pass' when it is not intake (slice 1 then answers it). A publish writes the
// records first, then its listed event; the caller writes the intake step and only then sends.
const handleIntake = async (
  deps: LineDeps,
  message: Inbound,
  asker: Realtor,
  areas: Area[],
  events: IntakeEvent[],
  voice: boolean,
): Promise<{ row: OpsEventRow; reply: string } | 'pass'> => {
  const state = foldDraft(events, deps.now);
  // The open listings are read only for a draft; a plain question never reads them.
  if (state.kind === 'none' && !message.attachment && !isAddPhrase(message.text)) return 'pass';
  const url = appUrl(deps.env);
  const dupes = await readDupeIndex(deps.api);
  const move = intake(state, message.text, {
    messageId: message.id,
    areas,
    dupes,
    realtorPhone: phoneKey({ number: `+${message.from}` }),
    appUrl: url,
    attachment: await attachmentOf(deps, message),
  });
  if (move.kind === 'pass') return 'pass';
  const intakeRow = (payload: RealtorIntake) =>
    realtorEvent('intake', {
      subjectId: asker.personId,
      occurredAt: message.sentAt ?? deps.now,
      refs: { personId: asker.personId },
      dedupeKey: message.id,
      payload: { ...payload, wa: message.from, ...(voice ? { voice: true as const } : {}) },
    });
  if (move.kind === 'step') return { row: intakeRow(move.payload), reply: move.reply };

  const published = await publishDraft(deps.api, { draftId: move.draftId, facts: move.facts, media: move.media, realtorId: asker.personId, areas, now: deps.now });
  const base = { v: 1 as const, messageId: message.id, draftId: move.draftId, delta: {} };
  if (!published.live) return { row: intakeRow({ ...base, step: 'cancelled' }), reply: GONE_REPLY };
  const { listingId, propertyId, ownerId, ownerReused } = published;
  // Its id comes from the draft: a retry after a crash writes it once.
  await deps.record(
    realtorEvent('listed', {
      subjectId: listingId,
      occurredAt: deps.now,
      refs: { personId: asker.personId, propertyId, listingId },
      dedupeKey: move.draftId,
      payload: { v: 1, draftId: move.draftId, listingId, propertyId, ownerId, ownerReused, sourcedById: asker.personId, channel: 'realtor_line' },
    }),
  );
  return { row: intakeRow({ ...base, step: 'published', listingId }), reply: publishedReply(move.facts, areas, url, listingId) };
};

export const graphOf = (env: Env) => {
  const graphUrl = graphBase(env.WA_GRAPH_URL);
  const token = env.WA_ACCESS_TOKEN?.trim();
  return graphUrl && token ? { graphUrl, token } : null;
};

// A photo or video is stored before its step is decided, so the step can name the Media it made. A voice note is
// text by now (src/realtor-line/voice.ts).
const attachmentOf = async (deps: LineDeps, message: Inbound): Promise<IntakeContext['attachment']> => {
  const attachment = message.attachment;
  if (!attachment || attachment.kind === 'VOICE') return null;
  if (attachment.kind === 'PIN') return { pin: { latitude: attachment.latitude, longitude: attachment.longitude } };
  const graph = graphOf(deps.env);
  const stored: Stored = graph
    ? await storeMedia(deps.api, { ...graph, fetch: deps.fetch, messageId: message.id, kind: attachment.kind, waMediaId: attachment.mediaId })
    : { outcome: 'failed' };
  return { stored };
};

export const answerInbound = async (deps: LineDeps, rawBody: string): Promise<LineResult> => {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, answered: 0, skipped: 0 };
  }
  const ourNumber = deps.env.WA_REALTOR_PHONE_NUMBER_ID?.trim();
  let areas: Area[] | null = null;
  let answered = 0;
  let skipped = 0;

  for (const message of parseInbound(body)) {
    const asker = ourNumber && message.phoneNumberId === ourNumber ? await findRealtor(deps.api, message.from) : null;
    if (!asker) {
      skipped++;
      continue;
    }
    areas ??= (await deps.api.readAll<{ id: string; name: string; medianPricePerM2: Money }>('areas', AREA_FIELDS)).map((area) => ({
      id: area.id,
      name: area.name,
      medianPerM2: egpAmount(area.medianPricePerM2),
    }));
    const events = await intakeEvents(deps.api, asker);
    // A message whose intake step is on record was handled; a retry of it does nothing.
    if (events.some((event) => event.payload?.messageId === message.id)) {
      skipped++;
      continue;
    }
    const { row, reply } = await handleMessage(deps, message, asker, areas, events);
    if ((await deps.record(row)) === 0) {
      skipped++;
      continue;
    }
    answered++;
    const graph = graphOf(deps.env);
    try {
      if (!graph) throw new Error('WA_GRAPH_URL or WA_ACCESS_TOKEN is not usable');
      await sendText({ ...graph, phoneNumberId: message.phoneNumberId, to: message.from, body: reply, fetch: deps.fetch });
    } catch (error) {
      console.error(`realtor line: no reply sent for ${message.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { ok: true, answered, skipped };
};

// A voice note is heard first and then read as the text it said, intake or question alike; its reply starts with
// what was heard. One not heard gets an asked event with no question, so a retry of it sends nothing.
const handleMessage = async (deps: LineDeps, message: Inbound, asker: Realtor, areas: Area[], events: IntakeEvent[]): Promise<{ row: OpsEventRow; reply: string }> => {
  if (message.attachment?.kind !== 'VOICE') {
    const handled = await handleIntake(deps, message, asker, areas, events, false);
    return handled === 'pass' ? answerQuestion(deps, message, asker, areas, false) : handled;
  }
  const notHeard = (voice: 'unheard' | 'off') =>
    realtorEvent('asked', {
      subjectId: asker.personId,
      occurredAt: deps.now,
      refs: { personId: asker.personId },
      dedupeKey: message.id,
      payload: { v: 1, messageId: message.id, question: '', kind: 'unknown', tools: [], recordIds: [], answered: false, voice },
    });
  // A retry of a voice note answered as a question (or not heard) has its asked event under the same id: it is not
  // fetched and transcribed again, and the caller's write of that row finds it and sends nothing.
  const answered = notHeard('unheard');
  if ((await deps.api.readWhereIn<{ id: string }>('opsEvents', 'id', 'id', [answered.id])).length) return { row: answered, reply: '' };
  const graph = graphOf(deps.env);
  const heard = await hear(graph && { ...graph, fetch: deps.fetch, mediaId: message.attachment.mediaId }, voiceServiceOf(deps.env), { messageId: message.id });
  if (heard.outcome !== 'heard') {
    return heard.outcome === 'off' ? { row: notHeard('off'), reply: VOICE_OFF_REPLY } : { row: answered, reply: VOICE_FAILED_REPLY };
  }
  const spoken: Inbound = { ...message, text: heard.text, attachment: null };
  const handled = await handleIntake(deps, spoken, asker, areas, events, true);
  const { row, reply } = handled === 'pass' ? await answerQuestion(deps, spoken, asker, areas, true) : handled;
  return { row, reply: `${heardLine(heard.text)}\n${reply}` };
};

// Slice 1: one read-only tool for a question.
const answerQuestion = async (deps: LineDeps, message: Inbound, asker: Realtor, areas: Area[], voice: boolean): Promise<{ row: OpsEventRow; reply: string }> => {
  const ask = parseQuestion(message.text, areas);
  const result = await runTool({ api: deps.api, realtor: asker, areas, appUrl: appUrl(deps.env), now: deps.now }, ask);
  const row = realtorEvent('asked', {
    subjectId: asker.personId,
    occurredAt: deps.now,
    refs: { personId: asker.personId },
    dedupeKey: message.id,
    payload: {
      v: 1,
      messageId: message.id,
      // A phone in a question (an owner's, typed without an add phrase) is not kept.
      question: message.text.slice(0, 500).replace(PHONE_LIKE, '…'),
      kind: ask.kind,
      tools: result ? [result.tool] : [],
      recordIds: result?.recordIds ?? [],
      answered: result !== null,
      ...(voice ? { voice: 'heard' as const } : {}),
    },
  });
  return { row, reply: answerText(result) };
};
