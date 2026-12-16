import { type JobSpec, type ModuleContract } from 'src/command-center/contract';
import { uid } from 'src/ids';

// The conformance rule for background jobs: every logic function on a schedule or a database trigger, and every
// process outside Twenty that src/command-center/processes.ts finds, is the job of exactly one module, and every
// job runs something that exists. manifest.spec runs it on the real build and the real repo and expects [].

export type BuiltFunction = {
  universalIdentifier: string;
  name: string;
  cronTriggerSettings?: unknown;
  databaseEventTriggerSettings?: unknown;
};

// `module.key` of every job, with its spec.
export const allJobs = (modules: readonly ModuleContract[]) =>
  modules.flatMap((module) => Object.entries(module.jobs).map(([key, spec]) => ({ ref: `${module.id}.${key}`, module: module.id, key, spec })));

// The spec of `module.key`, or null for a job no module declares (an old row, a renamed job).
export const jobSpec = (modules: readonly ModuleContract[], ref: string): JobSpec | null =>
  allJobs(modules).find((job) => job.ref === ref)?.spec ?? null;

// The fixed id of a switch's opsSwitch row; a switch with no row is on.
export const switchId = (module: string, key: string) => uid(`opsSwitch.${module}.${key}`);

export type SwitchRef = { ref: string; module: string; key: string; label: string; id: string };

// The switches of `module` that cover its job `jobKey`: off, any one of them keeps the job from running.
export const switchesCovering = (module: ModuleContract, jobKey: string): SwitchRef[] =>
  Object.entries(module.switches)
    .filter(([, spec]) => spec.jobs.includes(jobKey))
    .map(([key, spec]) => ({ ref: `${module.id}.${key}`, module: module.id, key, label: spec.label, id: switchId(module.id, key) }));

// Every health or switch entry that names no job of its own module, and every switch job that is not a logic
// function (the tracker enforces a switch, and only a logic function runs through it). manifest.spec expects [].
export const contractProblems = (modules: readonly ModuleContract[]): string[] =>
  modules.flatMap((module) => [
    ...Object.keys(module.health.jobs)
      .filter((key) => !module.jobs[key])
      .map((key) => `health ${module.id}.${key} names no job of ${module.id}`),
    ...Object.entries(module.switches).flatMap(([name, spec]) =>
      spec.jobs.flatMap((key) => {
        const job = module.jobs[key];
        if (!job) return [`switch ${module.id}.${name} names ${key}, no job of ${module.id}`];
        return 'function' in job.runs ? [] : [`switch ${module.id}.${name} names ${key}, which runs a process, not a logic function`];
      }),
    ),
  ]);

// Every way the build, the repo and the modules disagree, one line each.
export const unregisteredJobs = (functions: readonly BuiltFunction[], processesFound: readonly string[], modules: readonly ModuleContract[]): string[] => {
  const background = functions.filter((f) => f.cronTriggerSettings || f.databaseEventTriggerSettings);
  const jobs = allJobs(modules);
  const claims = new Map<string, string[]>();
  for (const { ref, spec } of jobs) {
    const target = 'function' in spec.runs ? `function ${spec.runs.function}` : `process ${spec.runs.process}`;
    claims.set(target, [...(claims.get(target) ?? []), ref]);
  }
  const problems: string[] = [];

  for (const f of background) {
    if (!claims.has(`function ${f.universalIdentifier}`)) problems.push(`function ${f.name} runs in the background but no module's jobs register it`);
  }
  for (const name of processesFound) {
    if (!claims.has(`process ${name}`)) problems.push(`process ${name} is started by the repo but no module's jobs register it`);
  }
  const functionIds = new Set(background.map((f) => f.universalIdentifier));
  const processNames = new Set(processesFound);
  for (const { ref, spec } of jobs) {
    if ('function' in spec.runs && !functionIds.has(spec.runs.function)) problems.push(`job ${ref} runs function ${spec.runs.function}, which is not a cron or trigger function of the build`);
    if ('process' in spec.runs && !processNames.has(spec.runs.process)) problems.push(`job ${ref} runs process ${spec.runs.process}, which nothing in the repo starts`);
  }
  for (const [target, refs] of claims) if (refs.length > 1) problems.push(`${target} is registered by ${refs.length} jobs: ${refs.join(', ')}`);
  return problems;
};

// A logic function as its file defines it (the config defineLogicFunction got).
export type LoadedFunction = { universalIdentifier: string; handler: unknown };

// Every shown job that runs a logic function must be built by trackedFunction as that very job, or its runs would
// never reach شغال دلوقتي while every registration check passes. `trackedJobOf` says which job a handler was
// built for (src/running/track.ts), or null for a handler trackedFunction did not build.
export const untrackedJobs = (
  functions: readonly LoadedFunction[],
  modules: readonly ModuleContract[],
  trackedJobOf: (handler: unknown) => string | null,
): string[] =>
  allJobs(modules).flatMap(({ ref, spec }) => {
    if (spec.lane !== 'shown' || !('function' in spec.runs)) return [];
    const id = spec.runs.function;
    const loaded = functions.find((f) => f.universalIdentifier === id);
    if (!loaded) return [`job ${ref} is shown but no logic function file defines ${id}`];
    const builtAs = trackedJobOf(loaded.handler);
    if (builtAs === ref) return [];
    return [`job ${ref} is shown but its function is ${builtAs ? `tracked as ${builtAs}` : 'not built with trackedFunction'}`];
  });
