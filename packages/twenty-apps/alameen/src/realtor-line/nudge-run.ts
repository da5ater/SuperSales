// One run of the realtor line's nudge job (B18 slice 5, #90): every realtor of ours who wrote intake in the last
// 24 h, his draft folded, planNudge's call, then the nudge's event and only then the send. The event's id comes
// from the realtor, the Cairo day and the nudge's place that day, so two runs at once send it once, and a send that
// fails is logged, not retried (the line's rule for replies too).
import { eventsOf, type OpsEventRow } from 'src/command-center/emit';
import { realtor as realtorModule } from 'src/command-center/modules/realtor.module';
import { egpAmount, type Money } from 'src/jobs/api';
import { phoneKey, phoneKeys, type Phones } from 'src/jobs/phone';
import { type IntakeEvent } from 'src/realtor-line/intake';
import { type Env, graphOf } from 'src/realtor-line/line';
import { isQuiet, type NudgeEvent, type NudgeSkip, planNudge, WINDOW_MS } from 'src/realtor-line/nudge';
import { REALTOR_FIELDS } from 'src/realtor-line/realtor';
import { AREA_FIELDS, type ReadApi } from 'src/realtor-line/tools';
import { sendText } from 'src/realtor-line/whatsapp';

export type NudgeDeps = {
  api: ReadApi;
  // Writes one event; returns rows created (0: another run wrote it first).
  record: (row: OpsEventRow) => Promise<number>;
  fetch: typeof fetch;
  env: Env;
  now: Date;
};

export type NudgeSummary = {
  sent: number;
  failed: number;
  skipped: Partial<Record<NudgeSkip | 'notOurs' | 'noPhone' | 'taken', number>>;
  off?: 'notSetUp' | 'quiet';
};

const realtorEvent = eventsOf(realtorModule);
const EVENT_FIELDS = 'subjectId occurredAt payload';

type PersonRow = { id: string; phones: Phones };
type Tagged<T> = T & { subjectId: string };

// The WhatsApp number to nudge him on: the one his newest intake message came from (slice 5 records it), else his
// primary phone. Only a number the line would answer as him: one realtor of ours holds it, and it is his.
const chatOf = (personId: string, intakes: readonly IntakeEvent[], realtors: readonly PersonRow[], now: Date): string | null => {
  const newest = [...intakes].filter((event) => Date.parse(event.occurredAt) <= now.getTime()).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
  const person = realtors.find((row) => row.id === personId);
  const key = newest?.payload.wa ? phoneKey({ number: `+${newest.payload.wa}` }) : person ? (phoneKeys(person.phones)[0] ?? null) : null;
  if (!key) return null;
  const holders = realtors.filter((row) => phoneKeys(row.phones).includes(key));
  return holders.length === 1 && holders[0].id === personId ? key.slice(1) : null;
};

export const sendNudges = async (deps: NudgeDeps): Promise<NudgeSummary> => {
  const summary: NudgeSummary = { sent: 0, failed: 0, skipped: {} };
  const skip = (reason: keyof NudgeSummary['skipped']) => (summary.skipped[reason] = (summary.skipped[reason] ?? 0) + 1);
  const graph = graphOf(deps.env);
  const ourNumber = deps.env.WA_REALTOR_PHONE_NUMBER_ID?.trim();
  if (!graph || !ourNumber) return { ...summary, off: 'notSetUp' };
  // Nothing is read in quiet hours: the job runs every 15 minutes all night.
  if (isQuiet(deps.now)) return { ...summary, off: 'quiet' };

  const since = new Date(deps.now.getTime() - WINDOW_MS).toISOString();
  // Twenty takes one operator per field, so the two bounds are two filters.
  const window = `and: [{ occurredAt: { gte: "${since}" } }, { occurredAt: { lte: "${deps.now.toISOString()}" } }]`;
  const recent = await deps.api.readAll<{ subjectId: string }>('opsEvents', 'subjectId', `{ eventType: { eq: "realtor.intake" }, ${window} }`);
  const ids = [...new Set(recent.map((event) => event.subjectId))];
  if (!ids.length) return summary;

  // A draft can have opened days before his last message, so his whole intake history is folded, as the line does.
  const intakes = await deps.api.readWhereIn<Tagged<IntakeEvent>>('opsEvents', EVENT_FIELDS, 'subjectId', ids, 'eventType: { eq: "realtor.intake" }');
  const nudges = await deps.api.readWhereIn<Tagged<NudgeEvent>>('opsEvents', EVENT_FIELDS, 'subjectId', ids, `eventType: { eq: "realtor.nudged" }, ${window}`);
  const asked = await deps.api.readWhereIn<{ subjectId: string; occurredAt: string }>('opsEvents', 'subjectId occurredAt', 'subjectId', ids, `eventType: { eq: "realtor.asked" }, ${window}`);
  // Every realtor of ours, not only these: a number two of them share is no one's, as on the line (findRealtor).
  const realtors = await deps.api.readAll<PersonRow>('people', REALTOR_FIELDS, '{ brokerStatus: { eq: OUR_REALTOR } }');
  const areas = (await deps.api.readAll<{ id: string; name: string; medianPricePerM2: Money }>('areas', AREA_FIELDS)).map((area) => ({
    id: area.id,
    name: area.name,
    medianPerM2: egpAmount(area.medianPricePerM2),
  }));

  for (const personId of ids) {
    // Taken off وسيط معانا since: the line no longer answers him, so it does not chase him either.
    if (!realtors.some((row) => row.id === personId)) {
      skip('notOurs');
      continue;
    }
    const his = intakes.filter((event) => event.subjectId === personId);
    const plan = planNudge(
      his,
      nudges.filter((event) => event.subjectId === personId),
      asked.filter((event) => event.subjectId === personId).map((event) => event.occurredAt),
      areas,
      deps.now,
    );
    if (plan.kind === 'skip') {
      skip(plan.reason);
      continue;
    }
    const to = chatOf(personId, his, realtors, deps.now);
    if (!to) {
      skip('noPhone');
      continue;
    }
    // One realtor's failed write or send never stops the others' nudges.
    try {
      const row = realtorEvent('nudged', {
        subjectId: personId,
        occurredAt: deps.now,
        refs: { personId },
        dedupeKey: `${plan.payload.day}#${plan.payload.nth}`,
        payload: plan.payload,
      });
      if ((await deps.record(row)) === 0) {
        skip('taken');
        continue;
      }
      await sendText({ ...graph, phoneNumberId: ourNumber, to, body: plan.text, fetch: deps.fetch });
      summary.sent++;
    } catch (error) {
      summary.failed++;
      console.error(`realtor line: nudge to ${personId} not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
};
