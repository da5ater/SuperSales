import { type EventKey, type ModuleContract, type PayloadOf, type Subject } from 'src/command-center/contract';
import { uid } from 'src/ids';
import { createOnce, type createApi } from 'src/jobs/api';

// The record ids Pulse and missions filter events by, each its own indexed column on opsEvent.
export type Refs = { personId?: string | null; propertyId?: string | null; listingId?: string | null };

export type EventInput<P> = {
  subjectId: string;
  // When it happened: the source record's updatedAt (createdAt for a new one), or the job's clock.
  occurredAt: Date;
  payload: P;
  refs?: Refs;
  // The workspace member who made the change; none for a job.
  actorId?: string | null;
  // What makes two reports of this event the same one; occurredAt when left out. Same key, same row.
  dedupeKey?: string;
};

// One opsEvent row, as the create mutation takes it.
export type OpsEventRow = {
  id: string;
  name: string;
  eventType: string;
  module: string;
  version: number;
  occurredAt: string;
  subjectObject: Subject;
  subjectId: string;
  personId: string | null;
  propertyId: string | null;
  listingId: string | null;
  actorId: string | null;
  payload: object;
};

// The event row builder of one module: only its declared events, each with its own payload type, and a payload
// whose `v` is not the declared version is refused. The id comes from the type, the subject and the dedupe key,
// so a replayed trigger or a rerun job writes the same id, which createOnce counts as done.
export const eventsOf =
  <M extends ModuleContract>(module: M) =>
  <K extends EventKey<M>>(key: K, input: EventInput<PayloadOf<M, K>>): OpsEventRow => {
    const spec = module.events[key];
    if (!spec) throw new Error(`${module.id} declares no event ${key}`);
    const payload = input.payload as PayloadOf<M, K>;
    if (payload.v !== spec.version) throw new Error(`${module.id}.${key} payload v${payload.v}, declared v${spec.version}`);
    const type = `${module.id}.${key}`;
    const dedupeKey = input.dedupeKey ?? input.occurredAt.toISOString();

    return {
      id: uid(`opsEvent.${type}.${input.subjectId}.${dedupeKey}`),
      name: spec.line(payload),
      eventType: type,
      module: module.id,
      version: spec.version,
      occurredAt: input.occurredAt.toISOString(),
      subjectObject: spec.subject,
      subjectId: input.subjectId,
      personId: input.refs?.personId ?? null,
      propertyId: input.refs?.propertyId ?? null,
      listingId: input.refs?.listingId ?? null,
      actorId: input.actorId ?? null,
      payload,
    };
  };

// Writes events, 200 per request; one already there (a replay, a rerun) counts as done. The only creator of
// opsEvent; an event is never edited or deleted, except that person-merge moves its person link (personId) from a
// merged duplicate to the keeper, as it does every reference. subjectId keeps the id the event was about.
export const emit = (api: Pick<ReturnType<typeof createApi>, 'createMany' | 'readWhereIn'>, rows: readonly OpsEventRow[]) =>
  createOnce(api, 'OpsEvent', 'OpsEvents', rows);

// emit() for a job: its own writes never wait on or fail with its events. A failure is logged and counted in
// the run's summary, and the run goes on.
export const emitFromJob = async (
  api: Parameters<typeof emit>[0],
  rows: readonly OpsEventRow[],
): Promise<{ emitted: number; failed: number }> => {
  try {
    return { emitted: await emit(api, rows), failed: 0 };
  } catch (error) {
    console.error(`could not write ${rows.length} events: ${error instanceof Error ? error.message : String(error)}`);
    return { emitted: 0, failed: rows.length };
  }
};

// A name as one unit inside an Arabic line (U+2068 … U+2069, the plain-text <bdi>), so a Latin name or its
// brackets keep their order.
export const isolate = (text: string) => `⁨${text}⁩`;
