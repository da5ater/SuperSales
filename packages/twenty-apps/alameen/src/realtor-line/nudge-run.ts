// One run of the realtor line's nudge job (B18 slice 5, #90): every realtor of ours who wrote intake in the last
// 24 h, his draft folded, planNudge's call, then the nudge's event and only then the send. The event's id comes
// from the realtor, the Cairo day and the nudge's place that day, so two runs at once send it once, and a send that
// fails is logged, not retried (the line's rule for replies too).
import { eventsOf, type OpsEventRow } from 'src/command-center/emit';
import { realtor as realtorModule } from 'src/command-center/modules/realtor.module';
import { egpAmount, type Money } from 'src/jobs/api';
import { phoneKeys, type Phones } from 'src/jobs/phone';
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

export type NudgeSummary = { sent: number; failed: number; skipped: Partial<Record<NudgeSkip | 'notOurs' | 'noPhone' | 'taken', number>>; off?: 'notSetUp' | 'quiet' };

const realtorEvent = eventsOf(realtorModule);
const EVENT_FIELDS = 'subjectId occurredAt payload';

type PersonRow = { id: string; brokerStatus: string | null; phones: Phones };

export const sendNudges = async (deps: NudgeDeps): Promise<NudgeSummary> => {
  const summary: NudgeSummary = { sent: 0, failed: 0, skipped: {} };
  const skip = (reason: keyof NudgeSummary['skipped']) => (summary.skipped[reason] = (summary.skipped[reason] ?? 0) + 1);
  const graph = graphOf(deps.env);
  const ourNumber = deps.env.WA_REALTOR_PHONE_NUMBER_ID?.trim();
  if (!graph || !ourNumber) return { ...summary, off: 'notSetUp' };
  // Nothing is read in quiet hours: the job runs every 15 minutes all night.
  if (isQuiet(deps.now)) return { ...summary, off: 'quiet' };

  const since = new Date(deps.now.getTime() - WINDOW_MS).toISOString();
  const recent = await deps.api.readAll<{ subjectId: string }>('opsEvents', 'subjectId', `{ eventType: { eq: "realtor.intake" }, occurredAt: { gte: "${since}" } }`);
  const ids = [...new Set(recent.map((event) => event.subjectId))];
  if (!ids.length) return summary;

  // A draft can have opened days before his last message, so his whole intake history is folded, as the line does.
  const intakes = await deps.api.readWhereIn<IntakeEvent & { subjectId: string }>('opsEvents', EVENT_FIELDS, 'subjectId', ids, 'eventType: { eq: "realtor.intake" }');
  const nudges = await deps.api.readWhereIn<NudgeEvent & { subjectId: string }>(
    'opsEvents',
    EVENT_FIELDS,
    'subjectId',
    ids,
    `eventType: { eq: "realtor.nudged" }, occurredAt: { gte: "${since}" }`,
  );
  const people = await deps.api.readWhereIn<PersonRow>('people', `${REALTOR_FIELDS} brokerStatus`, 'id', ids);
  const areas = (await deps.api.readAll<{ id: string; name: string; medianPricePerM2: Money }>('areas', AREA_FIELDS)).map((area) => ({
    id: area.id,
    name: area.name,
    medianPerM2: egpAmount(area.medianPricePerM2),
  }));

  for (const personId of ids) {
    const person = people.find((row) => row.id === personId);
    // Taken off وسيط معانا since: the line no longer answers him, so it does not chase him either.
    if (person?.brokerStatus !== 'OUR_REALTOR') {
      skip('notOurs');
      continue;
    }
    const plan = planNudge(
      intakes.filter((event) => event.subjectId === personId),
      nudges.filter((event) => event.subjectId === personId),
      areas,
      deps.now,
    );
    if (plan.kind === 'skip') {
      skip(plan.reason);
      continue;
    }
    // His primary phone first: the number the line knows him by.
    const to = phoneKeys(person.phones)[0]?.slice(1);
    if (!to) {
      skip('noPhone');
      continue;
    }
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
    try {
      await sendText({ ...graph, phoneNumberId: ourNumber, to, body: plan.text, fetch: deps.fetch });
      summary.sent++;
    } catch (error) {
      summary.failed++;
      console.error(`realtor line: nudge to ${personId} not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
};
