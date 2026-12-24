// The command center's module contract (#85). A module declares what it reports (events), what it asks of a
// person (decisions: the queue on اليوم), later what it can be told to do (commands, slice 6) and how to tell
// it is alive (health) and which of its jobs a person can switch off (switches). The command center reads only
// this, never a module's own code.

import { type createApi } from 'src/jobs/api';
import { type ViewerAccess } from 'src/roles/viewer';
import { type FieldRef } from 'src/roles/access';

// What an event is about: the record a line links to.
export type Subject = 'person' | 'listing' | 'property' | 'wish' | 'match';

// `object.field` a module's jobs write; `object.*` when they create rows of it (or write any field).
export type Write = `${string}.${string}`;

// Where an event comes from. A trigger is a database-event logic function on exactly this event and these
// fields, for what people change by hand. A job emits its own events in the run that made the change, so a
// burst of job writes costs one create, not a node process per row.
// A trigger may follow a write of the app's jobs on purpose, with why one write starts at most one run (as a
// reaction's `follows`).
export type Source =
  | {
      trigger: {
        eventName: `${string}.${'created' | 'updated'}`;
        updatedFields?: readonly string[];
        follows?: Readonly<Partial<Record<Write, string>>>;
      };
    }
  | { jobs: readonly string[] };

// Every payload carries its version as `v`, so a stored row says which shape it holds.
export type Payload = { v: number };

export type EventSpec<P extends Payload> = {
  version: P['v'];
  subject: Subject;
  source: Source;
  // The Arabic line the event list shows (the row's name).
  line: (payload: P) => string;
};

// Pins an event's payload type: event<{ v: 1; name: string }>({ version: 1, ... }).
export const event = <P extends Payload>(spec: EventSpec<P>): EventSpec<P> => spec;

// A trigger function that keeps derived state current (a readiness checklist, a file's fingerprint) and reports
// no event. `object.*` also runs it when a row is created, trashed, restored or destroyed.
export type Reaction = {
  function: string;
  trigger: { eventName: `${string}.${'created' | 'updated' | '*'}`; updatedFields?: readonly string[] };
  // Writes of the app's jobs it listens to on purpose, each with why one write starts at most one run.
  follows?: Readonly<Partial<Record<Write, string>>>;
};

// A price as the record holds it: EGP (or another currency) amount in whole pounds, null when empty.
export type Price = { amount: number | null; currency: string | null };

export type Api = ReturnType<typeof createApi>;

// What a source hands the queue for one open item. The queue adds module and type from the registry.
export type DecisionItem = {
  responseLine?: string;
  latestExchangeAt?: string;
  // The record the decision is about (task, match, person, ...).
  recordId: string;
  // Changes when the item changes: a skip holds only for the version it saw.
  version: string;
  // The Arabic line, user names wrapped by isolate() (the <bdi>/FSI rule).
  line: string;
  // Second line (listing name, phone, fit), or null.
  detail: string | null;
  // What is at stake, EGP; { amount: null } when unknown.
  money: Price;
  // ISO; urgency grows once it is past.
  dueAt: string | null;
  // What Edit opens.
  open: { subject: Subject | 'task' | 'post' | 'viewing' | 'groupPost' | 'pageComment' | 'connection'; id: string };
  // Text the row offers to copy (a post's caption, for the Facebook groups), when there is one.
  copy?: string | null;
  commentUrl?: string;
  pageReview?: string;
  trialReply?: string;
  trialReviewKey?: string;
  // Objects this one item shows beyond its type's `access.objects` (a match on a sighting), by universal id.
  objects?: readonly string[];
};

// What a decision type reads and writes, by universal id, for the viewer gate (#82, src/decisions/gate.ts): a person
// who cannot read every object, or every field, never sees the type; approve needs update on every object; money
// read from a field the person may not read is blanked before ranking.
export type DecisionAccess = { objects: readonly string[]; fields: readonly FieldRef[]; money: readonly FieldRef[] };

// One type of decision a module asks of a person.
export type DecisionSpec = {
  visibleTo?: (viewer: ViewerAccess) => boolean;
  // Arabic type label shown as a chip.
  label: string;
  // The type's base urgency.
  urgency: number;
  access: DecisionAccess;
  // Every open item of this type.
  read: (api: Api, now: Date) => Promise<DecisionItem[]>;
  // The approve button: its Arabic verb and a guarded write (false means the item was already settled, a string
  // is why it cannot be approved yet). Null for a type with nothing to approve on its own; it then has edit,
  // skip and snooze only. `seen` is the item as the queue re-read it, already checked against the version the
  // person answered (src/decisions/io.ts always passes it). `fields` are the fields the approve writes that a role may lock on its own (#114: only
  // Mohamed approves a visit photo); a person who cannot update every one of them cannot approve.
  approve: {
    label: string;
    run: (api: Api, recordId: string, now: Date, seen?: DecisionItem) => Promise<boolean | string>;
    fields?: readonly FieldRef[];
  } | null;
};

// One background job of a module: a logic function that runs on a schedule or a database trigger, or a named
// process outside Twenty (a box timer, a desktop sidecar). Every such function and process is the job of exactly
// one module (manifest.spec, src/command-center/jobs.ts), so شغال دلوقتي on اليوم can name and stop it.
export type JobSpec = {
  // The Arabic card title.
  label: string;
  // A logic function's universalIdentifier, or a process name as src/command-center/processes.ts finds it.
  runs: { function: string } | { process: string };
  // hidden: too short to be worth a card (a per-edit trigger); still registered, and never tracked.
  lane: 'shown' | 'hidden';
  // True only when the job checks for a stop between its units of work (src/running/track.ts).
  stop: boolean;
  // A RUNNING run with no beat for twice this long shows red.
  heartbeatSeconds: number;
};

// The beat of a tracked logic function: a killed run shows red 4 to 5 seconds after its last beat (twice this,
// plus the widget's one-second tick), the bound #101 sets. The tracker writes at most once per this interval.
export const DEFAULT_HEARTBEAT_SECONDS = 2;

// A job shown on شغال دلوقتي, beating every DEFAULT_HEARTBEAT_SECONDS, with no stop button, unless `more` says
// otherwise.
export const job = (label: string, runs: JobSpec['runs'], more: Partial<Pick<JobSpec, 'lane' | 'stop' | 'heartbeatSeconds'>> = {}): JobSpec => ({
  label,
  runs,
  lane: 'shown',
  stop: false,
  heartbeatSeconds: DEFAULT_HEARTBEAT_SECONDS,
  ...more,
});

// A kill switch: off stops every listed job of the module, both new runs and runs in flight (src/running/track.ts,
// src/health/io.ts). `jobs` are keys of this module's jobs, each a logic function (jobs.ts contractProblems).
export type SwitchSpec = { label: string; jobs: readonly string[] };

// A health job: how long it may go without a finished run before its module shows late (src/health/health.ts).
export type HealthSpec = { quietMinutes: number };

export type ModuleContract = {
  id: string;
  label: string;
  // Whether the module's events show in النبض. A private module's events (Vivia's listings and properties) never
  // do: the Pulse view's filter lists the shown modules, so a new module is hidden until it says otherwise.
  pulse: 'shown' | 'private';
  // Each event has its own payload type.
  events: Record<string, EventSpec<any>>;
  commands: Record<string, never>;
  // Keyed by type: the key of an item is `${module.id}.${type}.${recordId}`.
  decisions: Record<string, DecisionSpec>;
  reactions: Record<string, Reaction>;
  // The jobs whose last run says the module is alive, by job key, each with how long it may go without a finished
  // run: a five-minute cron 30, a nightly one 26 h (1560). Only scheduled jobs and outside processes belong here:
  // a trigger's silence says nothing (manifest.spec).
  health: { jobs: Readonly<Record<string, HealthSpec>> };
  // Keyed by switch: its row is `opsSwitch.${module.id}.${key}` (src/command-center/jobs.ts switchId).
  switches: Record<string, SwitchSpec>;
  // Keyed by job: a run's job is `${module.id}.${key}`.
  jobs: Record<string, JobSpec>;
  // Every object field the module's jobs write. No event trigger may listen to one (manifest.spec).
  writes: readonly Write[];
};

export const defineModule = <const M extends ModuleContract>(module: M): M => module;

export type EventKey<M extends ModuleContract> = keyof M['events'] & string;
export type EventType<M extends ModuleContract> = `${M['id']}.${EventKey<M>}`;
export type PayloadOf<M extends ModuleContract, K extends EventKey<M>> = M['events'][K] extends EventSpec<infer P> ? P : never;

// The databaseEventTriggerSettings of an event whose source is a trigger: the trigger function's settings come
// from the contract, so the two cannot drift.
export const triggerSettings = ({ source }: { source: Source }) => {
  if (!('trigger' in source)) throw new Error('this event comes from a job, not a trigger');
  const { eventName, updatedFields } = source.trigger;
  return { eventName, ...(updatedFields ? { updatedFields: [...updatedFields] } : {}) };
};

// The databaseEventTriggerSettings of a reaction's function, from the contract like triggerSettings.
export const reactionSettings = ({ trigger: { eventName, updatedFields } }: Reaction) => ({
  eventName,
  ...(updatedFields ? { updatedFields: [...updatedFields] } : {}),
});
