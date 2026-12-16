// One signed webhook body on the realtor line (B18, #90), after the route checked Meta's signature. Per text
// message: our number → a realtor of ours → parse → one read-only tool → the reply → the event → the send. The
// event's id comes from WhatsApp's message id, so a webhook retry creates no row and sends nothing: at most one
// reply per message, and a send that fails is logged, not retried.
import { eventsOf, type OpsEventRow } from 'src/command-center/emit';
import { realtor as realtorModule } from 'src/command-center/modules/realtor.module';
import { egpAmount, type Money } from 'src/jobs/api';
import { answerText } from 'src/realtor-line/answer';
import { parseQuestion } from 'src/realtor-line/ask';
import { findRealtor } from 'src/realtor-line/realtor';
import { type Area, AREA_FIELDS, type ReadApi, runTool } from 'src/realtor-line/tools';
import { graphBase, parseInbound, sendText } from 'src/realtor-line/whatsapp';

export type Env = Readonly<Record<string, string | undefined>>;

export type LineDeps = {
  api: ReadApi;
  // Writes the asked event; returns rows created (0: this message was answered before).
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
    const ask = parseQuestion(message.text, areas);
    const result = await runTool({ api: deps.api, realtor: asker, areas, appUrl: appUrl(deps.env), now: deps.now }, ask);
    const reply = answerText(result);
    const row = realtorEvent('asked', {
      subjectId: asker.personId,
      occurredAt: deps.now,
      refs: { personId: asker.personId },
      dedupeKey: message.id,
      payload: {
        v: 1,
        messageId: message.id,
        question: message.text.slice(0, 500),
        kind: ask.kind,
        tools: result ? [result.tool] : [],
        recordIds: result?.recordIds ?? [],
        answered: result !== null,
      },
    });
    if ((await deps.record(row)) === 0) {
      skipped++;
      continue;
    }
    answered++;
    const graphUrl = graphBase(deps.env.WA_GRAPH_URL);
    const token = deps.env.WA_ACCESS_TOKEN?.trim();
    try {
      if (!graphUrl || !token) throw new Error('WA_GRAPH_URL or WA_ACCESS_TOKEN is not usable');
      await sendText({ graphUrl, phoneNumberId: message.phoneNumberId, token, to: message.from, body: reply, fetch: deps.fetch });
    } catch (error) {
      console.error(`realtor line: no reply sent for ${message.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { ok: true, answered, skipped };
};
