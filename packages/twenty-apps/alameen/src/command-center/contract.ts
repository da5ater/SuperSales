// The command center's module contract (#85). A module declares what it reports (events), and later what it
// asks of a person (decisions, slice 2), what it can be told to do (commands, slice 6) and how to tell it is
// alive (health). The command center reads only this, never a module's own code.

// What an event is about: the record a line links to.
export type Subject = 'person' | 'listing' | 'property' | 'wish' | 'match';

// `object.field` a module's jobs write; `object.*` when they create rows of it (or write any field).
export type Write = `${string}.${string}`;

// Where an event comes from. A trigger is a database-event logic function on exactly this event and these
// fields, for what people change by hand. A job emits its own events in the run that made the change, so a
// burst of job writes costs one create, not a node process per row.
export type Source =
  | { trigger: { eventName: `${string}.${'created' | 'updated'}`; updatedFields?: readonly string[] } }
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

export type ModuleContract = {
  id: string;
  label: string;
  // Each event has its own payload type.
  events: Record<string, EventSpec<any>>;
  commands: Record<string, never>;
  decisions: Record<string, never>;
  reactions: Record<string, Reaction>;
  // The scheduled logic functions whose last run says the module is alive (slice 4 reads them).
  health: { functions: readonly string[] };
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
