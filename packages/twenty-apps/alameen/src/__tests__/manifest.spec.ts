import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { appBuild } from 'twenty-sdk/cli';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { beforeAll, describe, expect, it } from 'vitest';

import { type JobSpec, type ModuleContract, type Reaction } from 'src/command-center/contract';
import { allJobs, contractProblems, type LoadedFunction, unregisteredJobs, untrackedJobs } from 'src/command-center/jobs';
import { discoverProcesses } from 'src/command-center/processes';
import { MODULES } from 'src/command-center/registry';
import { APP_OBJECTS, LISTING, MARKET, REPORTS, ROLE, uid } from 'src/ids';
import { FIELDS, OBJECTS } from 'src/make-it-ours/state';
import { idField } from 'src/page-layouts/charts';
import { APP_OBJECT_ACCESS, type AppObjectKey, OUTSIDER_MAY_SEE, READ_ONLY_FIELDS, RESTRICTED_FIELDS, SALESPERSON_MAY_SEE, SEATS, type Seat } from 'src/roles/access';
import { seatObjectAccess } from 'src/roles/build-role';
import { trackedJobOf } from 'src/running/track';
import { SAYABILITY_BY_OBJECT } from 'src/vivia/sayable';

const APP_PATH = join(__dirname, '../..');
const ARABIC = /\p{Script=Arabic}/u;

// The parts of the built .twenty/output/manifest.json this test reads.
type Field = {
  universalIdentifier: string;
  name: string;
  type: string;
  label: string;
  description?: string;
  objectUniversalIdentifier: string;
  relationTargetObjectMetadataUniversalIdentifier?: string;
  universalSettings?: { relationType?: string };
  options?: { value: string; label: string }[];
};
type Manifest = {
  application: { displayName: string; applicationVariables?: Record<string, unknown> };
  objects: {
    universalIdentifier: string;
    labelIdentifierFieldMetadataUniversalIdentifier: string;
    nameSingular: string;
    namePlural: string;
    labelSingular: string;
    labelPlural: string;
    fields: Field[];
  }[];
  fields: Field[];
  views?: {
    universalIdentifier: string;
    name: string;
    type?: string;
    objectUniversalIdentifier: string;
    fields?: { fieldMetadataUniversalIdentifier: string; isVisible: boolean; position: number }[];
    sorts?: { universalIdentifier: string; fieldMetadataUniversalIdentifier: string; direction: string }[];
    filters?: { fieldMetadataUniversalIdentifier: string; operand: string; value: unknown }[];
  }[];
  navigationMenuItems?: { name?: string }[];
  logicFunctions: {
    universalIdentifier: string;
    name: string;
    sourceHandlerPath?: string;
    httpRouteTriggerSettings?: { path: string; isAuthRequired?: boolean };
    databaseEventTriggerSettings?: { eventName: string; updatedFields?: string[] };
    cronTriggerSettings?: { pattern: string };
  }[];
  pageLayouts?: { universalIdentifier: string; name: string; type: string; objectUniversalIdentifier: string; tabs?: Tab[] }[];
  pageLayoutTabs?: Tab[];
  roles: Role[];
};
type Role = {
  universalIdentifier: string;
  label: string;
  [flag: `can${string}`]: boolean | undefined;
  objectPermissions?: ({ objectUniversalIdentifier: string } & Record<string, unknown>)[];
  fieldPermissions?: { objectUniversalIdentifier: string; fieldUniversalIdentifier: string; canReadFieldValue?: boolean; canUpdateFieldValue?: boolean }[];
  permissionFlagUniversalIdentifiers?: string[];
};
type Tab = {
  universalIdentifier: string;
  layoutMode: string;
  title: string;
  widgets?: {
    universalIdentifier: string;
    title: string;
    type: string;
    gridPosition?: { row: number };
    objectUniversalIdentifier?: string;
    configuration?: { viewUniversalIdentifier?: string | null };
  }[];
};

// Default fields Twenty adds to every object that the UI never shows (system columns and the
// morph relations behind the Timeline, Files, Notes and Tasks tabs, whose tab titles Twenty translates).
// Twenty's system fields: an installed workspace refuses any change to their description, so they carry none.
const SYSTEM_DEFAULT_FIELDS = new Set(['createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy']);

const HIDDEN_DEFAULT_FIELDS = new Set([
  'id',
  'position',
  'searchVector',
  'timelineActivities',
  'attachments',
  'noteTargets',
  'taskTargets',
]);

let manifest: Manifest;
let outputDir: string;

beforeAll(async () => {
  const result = await appBuild({ appPath: APP_PATH });

  if (!result.success) throw new Error(result.error.message);
  outputDir = result.data.outputDir;
  manifest = JSON.parse(
    readFileSync(join(result.data.outputDir, 'manifest.json'), 'utf8'),
  );
}, 420_000);

// One line per entity: where it sits (by name, not by array index) and its universalIdentifier.
const identities = (node: unknown, path: string, out: string[]): string[] => {
  if (Array.isArray(node)) {
    node.forEach((child, index) => {
      const name =
        child?.nameSingular ??
        child?.name ??
        child?.value ??
        child?.label ??
        child?.title ??
        child?.universalIdentifier;

      identities(child, `${path}/${name ?? index}`, out);
    });
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      // Select options carry their identity in `id`.
      const isOptionId = key === 'id' && path.includes('.options/');

      if ((key === 'universalIdentifier' || isOptionId) && typeof value === 'string') {
        out.push(`${path} ${value}`);
      } else {
        identities(value, `${path}.${key}`, out);
      }
    }
  }

  return out;
};

describe('alameen manifest', () => {
  it('keeps every universalIdentifier (a changed one drops the entity and its data)', () => {
    expect(identities(manifest, '', []).sort()).toMatchSnapshot();
  });

  it('provides English for every Arabic metadata label, option and help text', () => {
    const catalog: Record<string, Record<string, string>> = JSON.parse(
      readFileSync(join(APP_PATH, '../../twenty-server/src/engine/core-modules/i18n/alameen.json'), 'utf8'),
    );
    const missing: string[] = [];
    const check = (item: unknown, owner?: string) => {
      if (!item || typeof item !== 'object') return;
      const id = 'universalIdentifier' in item && typeof item.universalIdentifier === 'string'
        ? item.universalIdentifier : owner;
      for (const [key, value] of Object.entries(item)) {
        if (Array.isArray(value)) {
          for (const child of value) check(child, id);
        } else if (typeof value === 'string' && ARABIC.test(value) &&
          ['name', 'displayName', 'title', 'label', 'labelSingular', 'labelPlural', 'description', 'shortLabel', 'longLabel'].includes(key)) {
          const translation = id && catalog[id]?.[value];
          if (!translation?.trim() || ARABIC.test(translation)) missing.push(`${id} ${key}: ${value}`);
        }
      }
    };
    for (const { object, ...labels } of OBJECTS) check(labels, object);
    for (const { field, label } of FIELDS) check({ label }, field);
    check(manifest.application);
    for (const variable of Object.values(manifest.application.applicationVariables ?? {})) check(variable);
    for (const [key, entries] of Object.entries(manifest)) {
      if (Array.isArray(entries) && ['objects', 'fields', 'views', 'navigationMenuItems', 'pageLayouts', 'pageLayoutTabs', 'commandMenuItems', 'frontComponents', 'logicFunctions', 'roles'].includes(key)) {
        for (const entry of entries) check(entry);
      }
    }
    expect(missing).toEqual([]);

    const field = manifest.objects.flatMap((object) => object.fields).find(({ label }) => ARABIC.test(label));
    if (!field) throw new Error('No packaged Arabic field');
    delete catalog[field.universalIdentifier][field.label];
    check(field);
    expect(missing).toContain(`${field.universalIdentifier} label: ${field.label}`);
  });

  it('labels everything a user sees in Arabic', () => {
    const notArabic: string[] = [];
    const expectArabic = (where: string, text: string | undefined) => {
      if (!text || !ARABIC.test(text)) notArabic.push(`${where}: ${text}`);
    };

    expectArabic('application', manifest.application.displayName);
    for (const object of manifest.objects) {
      expectArabic(`${object.nameSingular} singular`, object.labelSingular);
      expectArabic(`${object.nameSingular} plural`, object.labelPlural);
      for (const field of object.fields) {
        if (HIDDEN_DEFAULT_FIELDS.has(field.name)) continue;
        expectArabic(`${object.nameSingular}.${field.name}`, field.label);
        for (const option of field.options ?? []) {
          expectArabic(`${object.nameSingular}.${field.name} option`, option.label);
        }
      }
    }
    const ourObjects = new Set(manifest.objects.map((o) => o.universalIdentifier));

    for (const field of manifest.fields) {
      // Reverse sides of the default relations live on Twenty's own hidden objects.
      if (!ourObjects.has(field.objectUniversalIdentifier) && field.name.startsWith('target')) continue;
      expectArabic(`field ${field.name}`, field.label);
    }
    for (const view of manifest.views ?? []) expectArabic(`view ${view.name}`, view.name);
    for (const item of manifest.navigationMenuItems ?? []) {
      if (item.name !== undefined) expectArabic(`menu ${item.name}`, item.name);
    }
    for (const layout of manifest.pageLayouts ?? []) expectArabic(`page layout ${layout.name}`, layout.name);
    const tabs = [
      ...(manifest.pageLayouts ?? []).flatMap((layout) => layout.tabs ?? []),
      ...(manifest.pageLayoutTabs ?? []),
    ];

    for (const tab of tabs) {
      expectArabic(`tab ${tab.title}`, tab.title);
      for (const widget of tab.widgets ?? []) expectArabic(`widget ${widget.title}`, widget.title);
    }

    expect(notArabic).toEqual([]);
  });

  // The help line under a field tells a salesperson what to write: Arabic text and an example after مثال:.
  it('gives every field an Arabic help line with an example (مثال:)', () => {
    const missing: string[] = [];
    const check = (where: string, description: string | undefined) => {
      if (!description || !ARABIC.test(description) || !/مثال:\s*\S/u.test(description)) missing.push(where);
    };
    const ourObjects = new Set(manifest.objects.map((o) => o.universalIdentifier));
    const standardObjectNames = new Map<string, string>(
      Object.entries(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS).map(([name, { universalIdentifier }]) => [universalIdentifier, name]),
    );

    for (const object of manifest.objects) {
      for (const field of object.fields) {
        if (HIDDEN_DEFAULT_FIELDS.has(field.name) || SYSTEM_DEFAULT_FIELDS.has(field.name)) continue;
        check(`${object.nameSingular}.${field.name}`, field.description);
      }
    }
    for (const field of manifest.fields) {
      if (!ourObjects.has(field.objectUniversalIdentifier) && field.name.startsWith('target')) continue;
      check(`${standardObjectNames.get(field.objectUniversalIdentifier) ?? field.objectUniversalIdentifier}.${field.name}`, field.description);
    }

    expect(missing).toEqual([]);
  });

  it('keeps listing work tabs visible and groups activity under all details', () => {
    const tabs = manifest.pageLayouts?.find((layout) => layout.objectUniversalIdentifier === LISTING.object)?.tabs;
    expect(tabs?.map((tab) => tab.title)).toEqual(['الرئيسية', 'البوست', 'فيفيا', 'الترشيحات', 'المشاركات', 'التسويق', 'كل التفاصيل']);
    const details = tabs?.find((tab) => tab.title === 'كل التفاصيل');
    expect(details?.universalIdentifier).toBe(uid('pageLayout.listing.tab.details'));
    expect(details?.layoutMode).toBe('VERTICAL_LIST');
    expect(details?.widgets?.map((widget) => [widget.type, widget.gridPosition?.row])).toEqual([
      ['TIMELINE', 0],
      ['TASKS', 1],
      ['NOTES', 2],
      ['FILES', 3],
    ]);
    for (const name of ['timeline', 'tasks', 'notes', 'files']) {
      const widget = details?.widgets?.find((item) => item.type === name.toUpperCase());
      expect(widget?.universalIdentifier).toBe(uid(`pageLayout.listing.widget.detailsList.${name}`));
      expect(widget?.universalIdentifier).not.toBe(uid(`pageLayout.listing.widget.${name}`));
    }
  });

  // A record page's fields widgets show only the visible fields of the views they name (every field when one
  // names none), so a field left out of all of them, or a page pointing at another view, never shows. A page
  // may split its fields over several tabs, one fields widget each (the Property page, B16).
  it('shows record fields except the legacy area gap and uses the campaign card for marketing', () => {
    const missing: string[] = [];

    for (const object of manifest.objects) {
      const page = (manifest.pageLayouts ?? []).find(
        (layout) => layout.type === 'RECORD_PAGE' && layout.objectUniversalIdentifier === object.universalIdentifier,
      );
      const widgets = page?.tabs?.flatMap((tab) => tab.widgets ?? []).filter((w) => w.type === 'FIELDS') ?? [];

      if (object.universalIdentifier === APP_OBJECTS.marketingCampaign.object) {
        expect(widgets).toEqual([]);
        expect(page?.tabs?.[0].widgets).toMatchObject([
          { type: 'FRONT_COMPONENT', configuration: { frontComponentUniversalIdentifier: uid('frontComponent.marketingCampaign') } },
          { type: 'FIELD', configuration: { fieldMetadataId: APP_OBJECTS.marketingCampaign.field.listing } },
        ]);
        continue;
      }
      if (!widgets.length) {
        missing.push(`${object.nameSingular}: no record page with a fields widget`);
        continue;
      }
      const viewIds = widgets.map((widget) => widget.configuration?.viewUniversalIdentifier);
      if (viewIds.some((viewId) => !viewId)) continue;
      const shown = new Set(
        (manifest.views ?? [])
          .filter((v) => viewIds.includes(v.universalIdentifier))
          .flatMap((v) => v.fields ?? [])
          .filter((f) => f.isVisible)
          .map((f) => f.fieldMetadataUniversalIdentifier),
      );

      for (const field of object.fields) {
        if (field.universalIdentifier === LISTING.field.askingGapPercent) {
          expect(shown.has(field.universalIdentifier)).toBe(false);
          continue;
        }
        const shownElsewhere =
          field.type === 'RELATION' ||
          field.universalIdentifier === object.labelIdentifierFieldMetadataUniversalIdentifier ||
          field.name === 'deletedAt' ||
          HIDDEN_DEFAULT_FIELDS.has(field.name);

        if (!shownElsewhere && !shown.has(field.universalIdentifier)) missing.push(`${page!.name}: ${field.name}`);
      }
    }

    expect(missing).toEqual([]);
  });

  // A chart names its fields by universal id. One that is not on the widget's object makes the install fail
  // (or draws an empty chart), and only a live install would say so.
  it('has chart widgets that reference only fields of their object', () => {
    // Twenty's own objects (Person) are not in manifest.objects: their fields come from the SDK's constants and
    // the app's added fields in manifest.fields.
    const fieldsOf = (object: string) =>
      new Set([
        ...Object.values(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS)
          .filter((standard) => standard.universalIdentifier === object)
          .flatMap((standard) => Object.values(standard.fields).map((field) => field.universalIdentifier)),
        ...(manifest.objects.some((o) => o.universalIdentifier === object) ? [idField(object)] : []),
        ...manifest.objects.filter((o) => o.universalIdentifier === object).flatMap((o) => o.fields.map((f) => f.universalIdentifier)),
        ...manifest.fields.filter((f) => f.objectUniversalIdentifier === object).map((f) => f.universalIdentifier),
      ]);
    const referenced = (node: unknown, out: string[]): string[] => {
      if (Array.isArray(node)) node.forEach((child) => referenced(child, out));
      else if (node !== null && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) {
          // Chart settings say ...FieldMetadataUniversalIdentifier, a filter says fieldMetadataUniversalIdentifier.
          if (/fieldMetadataUniversalIdentifier$/i.test(key) && typeof value === 'string') out.push(value);
          else referenced(value, out);
        }
      }

      return out;
    };
    const wrong: string[] = [];
    let charts = 0;

    for (const layout of manifest.pageLayouts ?? []) {
      for (const widget of (layout.tabs ?? []).flatMap((tab) => tab.widgets ?? [])) {
        if (widget.type !== 'GRAPH') continue;
        charts += 1;
        const fields = fieldsOf(widget.objectUniversalIdentifier ?? '');

        for (const id of referenced(widget.configuration, [])) {
          if (!fields.has(id)) wrong.push(`${layout.name} / ${widget.title}: ${id}`);
        }
      }
    }

    expect(charts).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  // FIELD_ASC sorts a select's bars by their Arabic labels; a funnel reads in the select's own option order.
  it('orders select bars by option position', () => {
    const selectFields = new Set([
      ...manifest.objects.flatMap((o) => o.fields).filter((f) => f.type === 'SELECT').map((f) => f.universalIdentifier),
      ...manifest.fields.filter((f) => f.type === 'SELECT').map((f) => f.universalIdentifier),
    ]);
    const wrong = (manifest.pageLayouts ?? [])
      .flatMap((layout) => (layout.tabs ?? []).flatMap((tab) => tab.widgets ?? []))
      .map((widget) => ({ title: widget.title, configuration: widget.configuration as Record<string, unknown> | undefined }))
      .filter(({ configuration }) => selectFields.has(String(configuration?.primaryAxisGroupByFieldMetadataUniversalIdentifier)))
      .filter(({ configuration }) => configuration?.primaryAxisOrderBy !== 'FIELD_POSITION_ASC')
      .map(({ title }) => title);

    expect(wrong).toEqual([]);
  });

  it('keeps API names English: camelCase fields, UPPER_SNAKE option keys', () => {
    const bad: string[] = [];

    for (const field of [...manifest.objects.flatMap((o) => o.fields), ...manifest.fields]) {
      if (!/^[a-z][a-zA-Z0-9]*$/.test(field.name)) bad.push(field.name);
      for (const option of field.options ?? []) {
        if (!/^[A-Z][A-Z0-9_]*$/.test(option.value)) bad.push(`${field.name}=${option.value}`);
      }
    }

    expect(bad).toEqual([]);
  });

  // Twenty refuses an object or field named one of its reserved words ("This name is reserved") only at install,
  // so a name like jobRun's `job` passed every check here and failed live. The list is read from the monorepo's
  // twenty-shared source, since this app installs twenty-sdk from npm and has no twenty-shared of its own.
  it("names no object or field with a word Twenty reserves", () => {
    const source = readFileSync(join(APP_PATH, '../../twenty-shared/src/metadata/constants/reserved-metadata-name-keywords.constant.ts'), 'utf8');
    const reserved = new Set([...source.matchAll(/^\s*'([A-Za-z]+)',$/gm)].map((match) => match[1]));
    expect(reserved.has('job')).toBe(true);

    const names = [
      ...manifest.objects.flatMap((o) => [o.nameSingular, o.namePlural]),
      ...[...manifest.objects.flatMap((o) => o.fields), ...manifest.fields].map((f) => f.name),
    ];
    expect(names.filter((name) => reserved.has(name))).toEqual([]);
  });

  // Twenty applies a view's sorts in creation order (#196): a multi-sort view keys each sort by its position.
  it('keys every sort of a view with more than one sort by its position (sortsInOrder)', () => {
    const wrong = (manifest.views ?? []).flatMap((view) =>
      (view.sorts ?? []).length < 2
        ? []
        : (view.sorts ?? [])
            .filter((sort, position) => sort.universalIdentifier !== uid(`${view.universalIdentifier}.sort.${position}.${sort.fieldMetadataUniversalIdentifier}`))
            .map((sort) => `${view.name}: ${sort.fieldMetadataUniversalIdentifier}`),
    );
    expect(wrong).toEqual([]);
  });

  // Twenty refuses the whole manifest otherwise (validate-label-identifier-field-metadata-id-flat-view-field.util.ts).
  it("puts an app object's label field first and visible in every view that shows it", () => {
    const labelField = new Map(manifest.objects.map((o) => [o.universalIdentifier, o.labelIdentifierFieldMetadataUniversalIdentifier]));
    const wrong = (manifest.views ?? []).flatMap((view) => {
      const label = labelField.get(view.objectUniversalIdentifier);
      const fields = view.fields ?? [];
      const own = fields.find((f) => f.fieldMetadataUniversalIdentifier === label);
      if (!own) return [];
      // Strictly first: Twenty refuses a tie too.
      return own.isVisible && fields.every((f) => f === own || f.position > own.position) ? [] : [view.name];
    });
    expect(wrong).toEqual([]);
  });

  // The type checks the registry against ids.ts; this checks it against the fields the app really declares,
  // so a field added to Listing, Property or another object Vivia reads, in any file and under any id,
  // fails here until someone decides whether she may say it.
  it('classifies every field of every object Vivia reads as sayable or private', () => {
    const mismatched: string[] = [];

    for (const [objectId, registry] of Object.entries(SAYABILITY_BY_OBJECT)) {
      const object = manifest.objects.find((o) => o.universalIdentifier === objectId);
      const declared = [
        ...(object?.fields ?? []),
        ...manifest.fields.filter((f) => f.objectUniversalIdentifier === objectId),
      ]
        .map((f) => f.name)
        .filter((name) => !HIDDEN_DEFAULT_FIELDS.has(name));

      for (const name of declared) if (!(name in registry)) mismatched.push(`${object?.nameSingular}.${name}: not classified`);
      for (const name of Object.keys(registry)) if (!declared.includes(name)) mismatched.push(`${object?.nameSingular}.${name}: no such field`);
    }

    expect(mismatched).toEqual([]);
  });

  // sharp's native binary cannot be bundled: the function must load it at run time from the deps layer
  // (src/media/thumbnail.ts). Bundled, it builds fine and fails only when a photo arrives.
  it('leaves sharp out of the media-file bundle', () => {
    const bundle = readFileSync(join(outputDir, 'src/logic-functions/media-file.logic-function.mjs'), 'utf8');

    expect(bundle).toContain('createRequire(import.meta.url)("sharp")');
    expect(bundle.length).toBeLessThan(100_000);
  });
});

// The command center's rules for where events come from (#85, src/command-center/contract.ts).
describe('command center events', () => {
  const triggers = () => manifest.logicFunctions.filter((f) => f.databaseEventTriggerSettings);
  const declared = MODULES.flatMap((module) =>
    Object.entries(module.events).map(([key, spec]) => ({ type: `${module.id}.${key}`, source: spec.source })),
  );
  const declaredTriggers = declared.flatMap(({ type, source }) => ('trigger' in source ? [{ type, trigger: source.trigger }] : []));
  const writes: readonly string[] = MODULES.flatMap((module) => module.writes);
  const reactions = MODULES.flatMap((module) =>
    Object.entries(module.reactions).map(([key, reaction]): { type: string } & Reaction => ({ type: `${module.id}.${key}`, ...reaction })),
  );
  const reactionOf = (f: { universalIdentifier: string }) => reactions.find((r) => r.function === f.universalIdentifier);
  const sameTrigger = (trigger: { eventName: string; updatedFields?: readonly string[] }, eventName: string, updatedFields: readonly string[]) =>
    trigger.eventName === eventName && JSON.stringify(trigger.updatedFields ?? []) === JSON.stringify(updatedFields);

  it('runs a trigger function only for a declared event or reaction, and each declared trigger exactly once', () => {
    const label = ({ type, trigger }: { type: string; trigger: object }) => `${type} <- ${JSON.stringify(trigger)}`;
    const got = triggers().map((f) => {
      const { eventName, updatedFields = [] } = f.databaseEventTriggerSettings!;
      const reaction = reactionOf(f);
      const match = reaction
        ? sameTrigger(reaction.trigger, eventName, updatedFields) && reaction
        : declaredTriggers.find(({ trigger }) => sameTrigger(trigger, eventName, updatedFields));
      return match ? label(match) : `undeclared ${f.name}`;
    });
    const wanted = [...declaredTriggers, ...reactions].map(label);

    expect(got.sort()).toEqual(wanted.sort());
  });

  // A reaction may say `object.*`: it keeps state that a trash, restore or destroy changes too.
  it('names one object and one operation in every trigger, never opsEvent itself', () => {
    for (const f of triggers()) {
      const { eventName } = f.databaseEventTriggerSettings!;
      expect(eventName, f.name).toMatch(reactionOf(f) ? /^[a-z][a-zA-Z]*\.(created|updated|\*)$/ : /^[a-z][a-zA-Z]*\.(created|updated)$/);
      expect(eventName.startsWith('opsEvent.'), f.name).toBe(false);
    }
  });

  it('opens the event list on the Arabic line, newest first', () => {
    const object = manifest.objects.find((o) => o.nameSingular === 'opsEvent')!;
    const views = (manifest.views ?? []).filter((v) => v.objectUniversalIdentifier === object.universalIdentifier && v.type === 'TABLE');
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) {
      const [first] = [...(view.fields ?? [])].sort((a, b) => a.position - b.position);
      expect(first.fieldMetadataUniversalIdentifier, view.name).toBe(object.labelIdentifierFieldMetadataUniversalIdentifier);
      expect(first.isVisible, view.name).toBe(true);
      const occurredAt = object.fields.find((f) => f.name === 'occurredAt')!.universalIdentifier;
      expect(view.sorts?.[0], view.name).toMatchObject({ fieldMetadataUniversalIdentifier: occurredAt, direction: 'DESC' });
    }
  });

  it('runs every job event source as one of the app\'s functions', () => {
    const functions = new Set(manifest.logicFunctions.map((f) => f.universalIdentifier));
    const missing = declared.flatMap(({ type, source }) => ('jobs' in source ? source.jobs.filter((id: string) => !functions.has(id)).map((id: string) => `${type}: ${id}`) : []));

    expect(missing).toEqual([]);
  });

  // صحة الأقسام reads a module as late when a health job has not finished lately, so only jobs on a schedule (and
  // the outside processes) belong there, every scheduled function belongs to one, and each may be quiet for as long
  // as its cron says: every N minutes six runs (every five: 30 minutes), nightly 26 hours.
  it('checks the health of exactly the app\'s scheduled functions, each as quiet as its cron allows', () => {
    const scheduled = manifest.logicFunctions.filter((f) => f.cronTriggerSettings);
    const health = MODULES.flatMap((module: ModuleContract) =>
      Object.entries(module.health.jobs).map(([key, spec]) => ({ ref: `${module.id}.${key}`, job: module.jobs[key] as JobSpec | undefined, ...spec })),
    );
    const functions = health.flatMap(({ job }) => (job && 'function' in job.runs ? [job.runs.function] : []));
    // Every N minutes: six runs (every five: 30); daily: 26 h; monthly on one day: 34 days (a 31-day month and three spare).
    const every = (pattern: string) => Number(pattern.split(' ')[0].match(/^(?:\*|\d+-\d+)\/(\d+)$/)?.[1] ?? NaN);
    const quietFor = (pattern: string) =>
      every(pattern) ? 6 * every(pattern) : /^\d+ \d+ \* \* \*$/.test(pattern) ? 1560 : /^\d+ \d+ \d+ \* \*$/.test(pattern) ? 34 * 24 * 60 : null;

    expect(scheduled.length).toBeGreaterThan(0);
    expect([...functions].sort()).toEqual(scheduled.map((f) => f.universalIdentifier).sort());
    const wrong = health.flatMap(({ ref, job, quietMinutes }) => {
      if (!job || !('function' in job.runs)) return [];
      const id = job.runs.function;
      const pattern = (scheduled.find((f) => f.universalIdentifier === id)?.cronTriggerSettings as { pattern: string } | undefined)?.pattern ?? '';
      return quietFor(pattern) === quietMinutes ? [] : [`${ref}: ${pattern} -> ${quietMinutes}`];
    });
    expect(wrong).toEqual([]);
    expect(contractProblems(MODULES)).toEqual([]);
  });

  // شغال دلوقتي names and stops runs by their job, so a background function or process outside every module's
  // jobs would run unseen (src/command-center/jobs.ts; the planted cases are in jobs.spec.ts).
  it('registers every cron and trigger function, and every process the repo starts, as exactly one job', () => {
    expect(unregisteredJobs(manifest.logicFunctions, discoverProcesses(join(APP_PATH, '../../..')), MODULES)).toEqual([]);
  });

  // Every logic function file of the app, as defineLogicFunction got it, with its source.
  const loadFunctions = async () => {
    const dir = join(APP_PATH, 'src/logic-functions');
    const files = readdirSync(dir).filter((file) => file.endsWith('.logic-function.ts'));
    return Promise.all(
      files.map(async (file) => ({
        file: join(dir, file),
        config: ((await import(join(dir, file))) as { default: { config: LoadedFunction } }).default.config,
      })),
    );
  };

  // Registration alone passes for a shown job whose function never calls the tracker: its runs would never show.
  it('builds every shown job\'s function with trackedFunction, as that job', async () => {
    const functions = await loadFunctions();
    expect(functions.length).toBeGreaterThan(0);
    expect(untrackedJobs(functions.map(({ config }) => config), MODULES, trackedJobOf)).toEqual([]);
  });

  // أوقف on a job that never looks would show بيوقف… until the job ends on its own. A stop: true job's function file,
  // or a file it imports from src (the run code), must read run.stopRequested or call run.throwIfStopped().
  it('checks for a stop in the run code of every job that offers أوقف', async () => {
    const functions = await loadFunctions();
    const sourceOf = (path: string) => readFileSync(path.endsWith('.ts') ? path : `${path}.ts`, 'utf8');
    const unchecked = allJobs(MODULES).flatMap(({ ref, spec }) => {
      if (!spec.stop || !('function' in spec.runs)) return [];
      const id = spec.runs.function;
      const found = functions.find(({ config }) => config.universalIdentifier === id);
      if (!found) return [`${ref}: no file`];
      const source = readFileSync(found.file, 'utf8');
      const imported = [...source.matchAll(/from 'src\/([^']+)'/g)]
        .map((match) => match[1])
        .filter((path) => !path.startsWith('running/'))
        .map((path) => sourceOf(join(APP_PATH, 'src', path)));
      return [source, ...imported].some((text) => /\.(stopRequested|throwIfStopped)\b/.test(text)) ? [] : [ref];
    });
    expect(unchecked).toEqual([]);
  });

  // A trigger on something a job writes would start a node process per row of a job's burst (B6a: +720 MB for
  // 200 rows). Jobs emit their own events instead. A reaction or an event's trigger may follow a write it declares,
  // with the reason one write starts at most one run.
  it('never listens to an object or field the jobs write, unless a reaction declares it follows it', () => {
    const clashes = triggers().flatMap((f) => {
      const { eventName, updatedFields } = f.databaseEventTriggerSettings!;
      const declaredTrigger = declaredTriggers.find(({ trigger }) => sameTrigger(trigger, eventName, updatedFields ?? []));
      const follows: Readonly<Record<string, string | undefined>> = reactionOf(f)?.follows ?? declaredTrigger?.trigger.follows ?? {};
      const [object, operation] = eventName.split('.');
      const listens = (write: string) => {
        const [writeObject, writeField] = write.split('.');
        if (writeObject !== object) return false;
        if (operation === 'created') return writeField === '*';
        // Twenty filters on updatedFields only for updates: `object.*` also runs on every trash, restore and
        // destroy, which a job writes as deletedAt or `object.*`.
        if (operation === '*' && writeField === 'deletedAt') return true;
        return !updatedFields?.length || writeField === '*' || updatedFields.includes(writeField);
      };
      return writes.filter((w) => listens(w) && !follows[w]).map((w) => `${f.name} listens to ${w}`);
    });

    const stale = [...reactions.map((r) => ({ type: r.type, follows: r.follows })), ...declaredTriggers.map((t) => ({ type: t.type, follows: t.trigger.follows }))].flatMap((r) =>
      Object.keys(r.follows ?? {})
        .filter((w) => !writes.includes(w))
        .map((w) => `${r.type} follows ${w}, which no module writes`),
    );

    expect([...clashes, ...stale]).toEqual([]);
  });

  // The writes list is kept by hand; this finds every object the app's code creates or updates and checks it is
  // listed (`object.*` for a create).
  it('lists every object the code writes in a module\'s writes', () => {
    const src = join(APP_PATH, 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === '__tests__' ? [] : files(join(dir, e.name))) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
      );
    const lower = (name: string) => name[0].toLowerCase() + name.slice(1);
    const missing = new Set<string>();

    for (const file of files(src)) {
      const code = readFileSync(file, 'utf8');
      for (const [, call, singular] of code.matchAll(/\b(createMany|createOnce|updateByValue|updateByValueIds)\((?:api, )?'(\w+)'/g)) {
        const object = lower(singular);
        const created = call.startsWith('create');
        if (created ? !writes.includes(`${object}.*`) : !writes.some((w) => w.startsWith(`${object}.`))) missing.add(`${object}${created ? '.*' : ''} (${file.slice(src.length + 1)})`);
      }
      // By filter (plural) or by id (singular), in a string not sent to the metadata API (menus, widgets: no
      // record rows). A trash or restore writes deletedAt; a destroy, the whole row.
      const records = /(?<!metadata\()([`'])mutation(?:(?!\1)[\s\S])*?\b(update|restore|delete|destroy)(\w+?)\((?:filter|id)\b/g;
      for (const [, , verb, name] of code.matchAll(records)) {
        const object = MODULE_OBJECT[lower(name)] ?? lower(name);
        const listed =
          verb === 'update'
            ? writes.some((w) => w.startsWith(`${object}.`))
            : writes.includes(`${object}.*`) || (verb !== 'destroy' && writes.includes(`${object}.deletedAt`));
        if (!listed) missing.add(`${object} (${verb}, ${file.slice(src.length + 1)})`);
      }
    }

    expect([...missing]).toEqual([]);
  });
});

// النبض shows the events of the modules that say they are for it, and never a private module's (#85 slice 3).
describe('pulse audience', () => {
  const pulse = () => {
    const object = manifest.objects.find((o) => o.nameSingular === 'opsEvent')!;
    const moduleField = object.fields.find((f) => f.name === 'module')!.universalIdentifier;
    const view = (manifest.views ?? []).find((v) => v.objectUniversalIdentifier === object.universalIdentifier && v.type === 'TABLE_WIDGET')!;
    return { view, moduleField };
  };

  it('has every module say whether its events show in النبض', () => {
    for (const module of MODULES) expect(['shown', 'private'], module.id).toContain(module.pulse);
  });

  // An empty OR group shows every event, private ones too, so a feed with no shown module must not build.
  it('has at least one shown module, with a filter on it in a group', () => {
    const { view, moduleField } = pulse();
    expect(MODULES.some((module) => module.pulse === 'shown')).toBe(true);
    expect((view.filters ?? []).filter((f) => f.fieldMetadataUniversalIdentifier === moduleField).length).toBeGreaterThan(0);
  });

  it('filters the feed on exactly the shown modules, so a private or new module is out by default', () => {
    const { view, moduleField } = pulse();
    const filtered = (view.filters ?? []).map((f) => (f.fieldMetadataUniversalIdentifier === moduleField ? f.value : `other: ${f.fieldMetadataUniversalIdentifier}`));

    expect(filtered.sort()).toEqual(MODULES.filter((m) => m.pulse === 'shown').map((m) => m.id).sort());
  });

  // Twenty's text filter is a contains, so one module's id inside another's would show the second's events too.
  it('keeps module ids from containing one another', () => {
    for (const a of MODULES) for (const b of MODULES) if (a !== b) expect(b.id.includes(a.id), `${b.id} contains ${a.id}`).toBe(false);
  });

  type Grid = { row: number; column: number; rowSpan: number; columnSpan: number };
  // The manifest types a widget's gridPosition as { row } only; the layout file sets all four.
  const todayWidgets = (name: string) =>
    (manifest.pageLayouts ?? []).find((layout) => layout.name === 'اليوم')!.tabs!
      .find((tab) => tab.title === name)!.widgets!
      .map((widget) => ({ title: widget.title, gridPosition: widget.gridPosition as Grid }))
      .sort((a, b) => a.gridPosition.row - b.gridPosition.row || a.gridPosition.column - b.gridPosition.column);

  it('keeps appointments and decisions above quota and moves every supporting widget to Agent work', () => {
    expect(todayWidgets('اليوم').map((w) => w.title)).toEqual(['المعاينات الجاية', 'القرارات', 'حصة النهارده']);
    expect(todayWidgets('شغل المساعد').map((w) => w.title)).toEqual(['مكالمات النهارده', 'عروض ناقصها حاجة لفيفيا', 'جديد', 'شغال دلوقتي', 'صحة الأقسام', 'الصفقات الشغالة', 'النبض']);
    expect(todayWidgets('اليوم')[1].gridPosition.columnSpan).toBe(12);
  });

  it.each(['اليوم', 'شغل المساعد'])('keeps every widget within its grid without overlap on %s', (name) => {
    const widgets = todayWidgets(name);
    for (const { gridPosition: g } of widgets) {
      expect(g.column).toBeGreaterThanOrEqual(0);
      expect(g.column + g.columnSpan).toBeLessThanOrEqual(12);
    }
    const cells = new Set<string>();
    for (const { title, gridPosition: g } of widgets)
      for (let row = g.row; row < g.row + g.rowSpan; row++)
        for (let column = g.column; column < g.column + g.columnSpan; column++) {
          expect(cells.has(`${row}:${column}`), `${title} overlaps at ${row}:${column}`).toBe(false);
          cells.add(`${row}:${column}`);
        }
  });
});

// Plural object names in mutations, back to the singular the writes list uses.
const MODULE_OBJECT: Record<string, string> = { matches: 'match', viewings: 'viewing', people: 'person', companies: 'company', opportunities: 'opportunity', dashboards: 'dashboard', decisionMarks: 'decisionMark', posts: 'post', listingSeens: 'listingSeen', groupPosts: 'groupPost', deals: 'deal', jobRuns: 'jobRun', opsSwitches: 'opsSwitch' };


// #82: the team's roles (src/roles). Permissions are the one place a mistake leaks money, so each rule of the design
// is checked against the built manifest, not the tables alone.
describe('roles', () => {
  const SEAT_ROLE: Record<Seat, string> = { salesperson: ROLE.salesperson, partner: ROLE.partner, outsider: ROLE.outsider };
  const roleOf = (seat: Seat) => manifest.roles.find((r) => r.universalIdentifier === SEAT_ROLE[seat])!;
  const appRole = () => manifest.roles.find((r) => r.universalIdentifier === uid('role.default'))!;
  // An object's own fields do not repeat its id in the manifest.
  const allFields = () => [...manifest.objects.flatMap((o) => o.fields.map((f) => ({ ...f, objectUniversalIdentifier: o.universalIdentifier }))), ...manifest.fields];
  const access = (seat: Seat, object: string) => seatObjectAccess(seat).find((row) => row.object === object)?.access;
  const restricted = (seat: Seat) => new Set(RESTRICTED_FIELDS[seat].map(({ field }) => field));

  it('classifies every object of the app exactly once', () => {
    const declared = (Object.keys(APP_OBJECTS) as AppObjectKey[]).map((key) => APP_OBJECTS[key].object);

    expect([...declared].sort()).toEqual(manifest.objects.map((o) => o.universalIdentifier).sort());
    expect(Object.keys(APP_OBJECT_ACCESS).sort()).toEqual(Object.keys(APP_OBJECTS).sort());
  });

  it('gives each seat nothing by default and an explicit row with all four rights for every non-system object', () => {
    for (const seat of SEATS) {
      const role = roleOf(seat);
      expect(role, seat).toBeDefined();
      expect(role, seat).toMatchObject({
        canReadAllObjectRecords: false,
        canUpdateAllObjectRecords: false,
        canSoftDeleteAllObjectRecords: false,
        canDestroyAllObjectRecords: false,
        canUpdateAllSettings: false,
        canAccessAllTools: false,
        canBeAssignedToUsers: true,
        canBeAssignedToAgents: false,
        canBeAssignedToApiKeys: false,
      });
      expect(role.permissionFlagUniversalIdentifiers ?? [], seat).toEqual([]);
      const rows = role.objectPermissions ?? [];
      const wanted = seatObjectAccess(seat).map(({ object }) => object);
      expect(rows.map((r) => r.objectUniversalIdentifier).sort(), seat).toEqual([...wanted].sort());
      expect(wanted, seat).toEqual(expect.arrayContaining(manifest.objects.map((o) => o.universalIdentifier)));
      for (const row of rows) {
        for (const right of ['canReadObjectRecords', 'canUpdateObjectRecords', 'canSoftDeleteObjectRecords', 'canDestroyObjectRecords']) {
          expect(typeof row[right], `${seat} ${row.objectUniversalIdentifier} ${right}`).toBe('boolean');
        }
        expect([row.canSoftDeleteObjectRecords, row.canDestroyObjectRecords], `${seat} ${row.objectUniversalIdentifier}`).toEqual([false, false]);
      }
    }
  });

  it('lets the partner plan campaigns while keeping them private from both sales seats', () => {
    const campaign = APP_OBJECTS.marketingCampaign.object;
    expect(access('partner', campaign)).toBe('edit');
    expect(access('salesperson', campaign)).toBe('none');
    expect(access('outsider', campaign)).toBe('none');
  });

  it('keeps the money objects from the salesperson and gives them to the partner', () => {
    for (const key of ['deal', 'dealPayment', 'dealVariable', 'sighting', 'post', 'postStat', 'opsEvent'] as const) {
      expect(access('salesperson', APP_OBJECTS[key].object), key).toBe('none');
    }
    for (const key of ['deal', 'dealPayment'] as const) expect(access('partner', APP_OBJECTS[key].object), key).toBe('edit');
  });

  it('keeps incoming Page comments private to the admin', () => {
    for (const seat of SEATS) {
      expect(access(seat, APP_OBJECTS.pageComment.object)).toBe('none');
      expect(access(seat, APP_OBJECTS.facebookConsent.object)).toBe('none');
    }
  });

  it('limits the calculator to sale evidence, derived prices and run tracking', () => {
    const role = manifest.roles.find((r) => r.universalIdentifier === uid('role.areaPriceCalculator'))!;
    expect(role).toMatchObject({
      label: 'حاسبة أسعار المناطق',
      canReadAllObjectRecords: false,
      canUpdateAllObjectRecords: false,
      canSoftDeleteAllObjectRecords: false,
      canDestroyAllObjectRecords: false,
      canUpdateAllSettings: false,
      canAccessAllTools: false,
      canBeAssignedToUsers: false,
      canBeAssignedToAgents: false,
      canBeAssignedToApiKeys: false,
      permissionFlagUniversalIdentifiers: [],
    });
    const rows = role.objectPermissions ?? [];
    expect(rows).toHaveLength(6);
    for (const key of ['sighting', 'deal', 'area', 'property', 'listing', 'jobRun'] as const) {
      const object = APP_OBJECTS[key].object;
      expect(rows.find((row) => row.objectUniversalIdentifier === object), key).toMatchObject({
        canReadObjectRecords: true,
        canUpdateObjectRecords: ['area', 'property', 'listing', 'jobRun'].includes(key),
        canSoftDeleteObjectRecords: key === 'jobRun',
        canDestroyObjectRecords: false,
      });
    }

    const fields = (key: AppObjectKey, right: 'canReadFieldValue' | 'canUpdateFieldValue') =>
      allFields().filter((field) => field.objectUniversalIdentifier === APP_OBJECTS[key].object
        && !SYSTEM_DEFAULT_FIELDS.has(field.name) && !HIDDEN_DEFAULT_FIELDS.has(field.name)
        && role.fieldPermissions?.find((row) => row.fieldUniversalIdentifier === field.universalIdentifier)?.[right] !== false)
        .map((field) => field.name).sort();

    expect(fields('sighting', 'canReadFieldValue')).toEqual(['dealType', 'price', 'priceUnit', 'property', 'seenAt', 'source']);
    expect(fields('deal', 'canReadFieldValue')).toEqual(['agreedAt', 'dealType', 'property', 'soldPrice', 'stage']);
    expect(fields('area', 'canReadFieldValue')).toEqual(['medianPricePerM2', 'priceAudit']);
    expect(fields('property', 'canReadFieldValue')).toEqual(['area', 'marketEstimate', 'sizeM2']);
    expect(fields('listing', 'canReadFieldValue')).toEqual(['askingGapPercent', 'askingPrice', 'dealType', 'property']);
    expect(fields('area', 'canUpdateFieldValue')).toEqual(['medianPricePerM2', 'priceAudit']);
    expect(fields('property', 'canUpdateFieldValue')).toEqual(['marketEstimate']);
    expect(fields('listing', 'canUpdateFieldValue')).toEqual(['askingGapPercent']);
  });

  it('does not let anyone be given the app role', () => {
    expect(appRole()).toMatchObject({ canBeAssignedToUsers: false, canBeAssignedToAgents: false, canBeAssignedToApiKeys: false });
  });

  // A new money field on something he reads fails here until someone decides whether he may see it.
  it('restricts every money field the salesperson can read, or says why he may see it', () => {
    const MONEY = /price|amount|percent|share|commission|collected|fee|estimate|owed|reward|cost|paid|deposit|balance|profit|discount|budget/i;
    const maySee = new Set(SALESPERSON_MAY_SEE.map(({ field }) => field));
    const hidden = restricted('salesperson');
    const open = allFields()
      .filter((f) => !['RELATION', 'MORPH_RELATION'].includes(f.type) && (f.type === 'CURRENCY' || MONEY.test(f.name)))
      .filter((f) => access('salesperson', f.objectUniversalIdentifier) !== 'none')
      .filter((f) => !hidden.has(f.universalIdentifier) && !maySee.has(f.universalIdentifier))
      .map((f) => f.name);

    expect(open).toEqual([]);
    expect(SALESPERSON_MAY_SEE.filter(({ field }) => hidden.has(field))).toEqual([]);
    const known = new Set(allFields().map((f) => f.universalIdentifier));
    expect(SALESPERSON_MAY_SEE.filter(({ field }) => !known.has(field))).toEqual([]);
  });

  // #117: the outsider reads only what nobody outside may be denied. A new field on a listing, property or area
  // fails here until someone decides whether an outside agent may read it.
  it('gives the outsider read-only listings, properties and areas, and nothing else', () => {
    const readable = seatObjectAccess('outsider').filter(({ access }) => access !== 'none');

    expect(readable.map(({ access }) => access)).toEqual(readable.map(() => 'read'));
    expect(readable.map(({ object }) => object).sort()).toEqual([APP_OBJECTS.listing.object, APP_OBJECTS.property.object, APP_OBJECTS.area.object].sort());
  });

  it('hides from the outsider everything Vivia keeps private, and every money field, or says why he may see it', () => {
    const MONEY = /price|amount|percent|share|commission|collected|fee|estimate|owed|reward|cost|paid|deposit|balance|profit|discount|budget/i;
    const maySee = new Set(OUTSIDER_MAY_SEE.map(({ field }) => field));
    const hidden = restricted('outsider');
    // A system object (the history, attachments) has no seat row: Twenty decides those, not this table.
    const readable = (object: string | undefined) => object !== undefined && ['read', 'edit'].includes(access('outsider', object) ?? 'none');
    const isPrivate = (f: { name: string; objectUniversalIdentifier: string }) => {
      const rule = SAYABILITY_BY_OBJECT[f.objectUniversalIdentifier]?.[f.name];
      return rule === 'PRIVATE' || (typeof rule === 'object' && 'gate' in rule);
    };
    const fields = allFields().filter((f) => readable(f.objectUniversalIdentifier));
    // A list of rows he cannot read (deals, shares) answers him nothing. A many-to-one relation does not: its id
    // column (ownerId) answers a select, filter and group by whatever the target, so it must be hidden or explained.
    const toOne = (f: Field) => f.universalSettings?.relationType === 'MANY_TO_ONE';
    const open = fields
      .filter((f) => !['RELATION', 'MORPH_RELATION'].includes(f.type) || toOne(f) || readable(f.relationTargetObjectMetadataUniversalIdentifier))
      .filter((f) => isPrivate(f) || f.type === 'CURRENCY' || MONEY.test(f.name) || (toOne(f) && !readable(f.relationTargetObjectMetadataUniversalIdentifier)))
      .filter((f) => !hidden.has(f.universalIdentifier) && !maySee.has(f.universalIdentifier))
      .map((f) => f.name);

    expect(open).toEqual([]);
    expect(OUTSIDER_MAY_SEE.filter(({ field }) => hidden.has(field))).toEqual([]);
    expect(OUTSIDER_MAY_SEE.filter(({ object, field }) => !fields.some((f) => f.universalIdentifier === field && f.objectUniversalIdentifier === object))).toEqual([]);
    // The outsider view is Vivia's: nothing hidden from him is something she says to buyers.
    expect(fields.filter((f) => hidden.has(f.universalIdentifier) && f.objectUniversalIdentifier in SAYABILITY_BY_OBJECT && !isPrivate(f)).map((f) => f.name)).toEqual([]);
  });

  it('restricts only fields that exist on their object and that Twenty can hide', () => {
    const labelFields = new Set([
      ...manifest.objects.map((o) => o.labelIdentifierFieldMetadataUniversalIdentifier),
      ...Object.values(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS).map((o) => (o.fields as Record<string, { universalIdentifier: string }>).name?.universalIdentifier),
    ]);
    for (const seat of SEATS) {
      const role = roleOf(seat);
      for (const { object, field } of RESTRICTED_FIELDS[seat]) {
        expect(allFields().some((f) => f.universalIdentifier === field && f.objectUniversalIdentifier === object), `${seat} ${field}`).toBe(true);
        expect(labelFields.has(field), `${seat} ${field} is a label field`).toBe(false);
        expect(access(seat, object), `${seat} ${field}: a restriction on an object the seat cannot read`).not.toBe('none');
      }
      for (const { object, field } of READ_ONLY_FIELDS[seat]) {
        expect(allFields().some((f) => f.universalIdentifier === field && f.objectUniversalIdentifier === object), `${seat} ${field}`).toBe(true);
        expect(labelFields.has(field), `${seat} ${field} is a label field`).toBe(false);
        expect(access(seat, object), `${seat} ${field}: read-only on an object the seat cannot edit`).toBe('edit');
        // Twenty takes one permission per field: a field both hidden and read-only would fail the install.
        expect(restricted(seat).has(field), `${seat} ${field} is restricted and read-only`).toBe(false);
      }
      // A read-only row only restricts: Twenty refuses canReadFieldValue on it (ONLY_FIELD_RESTRICTION_ALLOWED).
      expect((role.fieldPermissions ?? []).map((f) => [f.fieldUniversalIdentifier, f.canReadFieldValue, f.canUpdateFieldValue])).toEqual([
        ...RESTRICTED_FIELDS[seat].map(({ field }) => [field, false, false]),
        ...READ_ONLY_FIELDS[seat].map(({ field }) => [field, undefined, false]),
      ]);
    }
  });

  // #114: only Mohamed (Twenty's Admin, no seat) approves a visit photo, and only the trust job writes the end date.
  it('lets no seat write the visit approval or the موثّق end date', () => {
    for (const seat of SEATS) {
      // Read-only, or hidden outright for a seat that must not see the badge's parts at all.
      const locked = [...READ_ONLY_FIELDS[seat], ...RESTRICTED_FIELDS[seat]].map(({ field }) => field);
      expect(locked, seat).toEqual(expect.arrayContaining([LISTING.field.visitApprovedAt, LISTING.field.visitApprovedFor, LISTING.field.trustedUntil]));
    }
  });

  // An app route runs with the app role, which reads everything; only the viewer gate keeps it to the caller's.
  // Twenty runs every route with the caller's role; a route a person's page calls reads that role first so it can
  // leave out what the person can't read instead of failing. A route only a machine calls needs no such answer.
  const MACHINE_ROUTES: Record<string, string> = {
    'group-posts': 'the group reader posts batches, not a page a person opens; Twenty refuses a role that cannot write groups',
    'group-replies-pause': 'the desktop watcher calls it on a Facebook checkpoint; no page of a person does',
  };
  // A route with no Twenty token at all: its caller is a machine outside, and its handler checks that caller's own
  // proof first, the call named here.
  const PUBLIC_ROUTES: Record<string, { why: string; gate: string }> = {
    'facebook-return': { why: 'Only a matching unexpired consent state can receive a code', gate: 'facebookReturn(' },
    'page-comments': { why: 'Meta signs the original Page callback body with the comment app secret', gate: 'verifySignature(' },
    'page-comments-verify': { why: 'Meta proves the Page callback verification token', gate: 'challengeAnswer(' },
    'realtor-line': { why: "WhatsApp's webhook (B18): Meta cannot send a Twenty token, it signs the body", gate: 'verifySignature(' },
    'realtor-line-verify': { why: "Meta's webhook challenge: answers only for WA_VERIFY_TOKEN, reads nothing", gate: 'challengeAnswer(' },
  };
  // readViewerAccess reads the caller's object rights; mayConnect (src/connections/io.ts) reads their APPLICATIONS
  // permission, which the الاتصالات routes need: they read no records and save app variables.
  const PERSON_ROUTE_GATE = /readViewerAccess\(|mayConnect\(/;
  it('gates every route a person calls on the caller\'s role', () => {
    const routes = manifest.logicFunctions.filter((f) => f.httpRouteTriggerSettings);

    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const handlerSource = readFileSync(join(APP_PATH, route.sourceHandlerPath!), 'utf8');
      if (route.name in PUBLIC_ROUTES) {
        expect(route.httpRouteTriggerSettings?.isAuthRequired, route.name).toBe(false);
        expect(handlerSource, route.name).toContain(PUBLIC_ROUTES[route.name].gate);
        continue;
      }
      expect(route.httpRouteTriggerSettings?.isAuthRequired, route.name).toBe(true);
      if (route.name in MACHINE_ROUTES) continue;
      expect(handlerSource, route.name).toMatch(PERSON_ROUTE_GATE);
    }
    expect([...Object.keys(MACHINE_ROUTES), ...Object.keys(PUBLIC_ROUTES)].filter((name) => !routes.some((route) => route.name === name))).toEqual([]);
  });

  // Mohamed's pages: a widget the salesperson can read must say why, or he sees numbers there.
  it('shows the salesperson and the outsider only lock cards, or a reason, on the manager\'s pages', () => {
    const SALESPERSON_MAY_SEE_WIDGET: Record<string, string> = {
      'عروض متاحة': 'a count of listings, which he sees in the listings table anyway; no money',
      'عروض محتاجة تأكيد': 'the same, a count of listings',
      'العروض حسب الحالة': 'the same, listings by status',
      'تحصيل العمولة': 'The commission route checks access to deals and payments and returns no records to restricted seats.',
      'الهدف الشهري': 'a front component over /s/monthly-target, which runs with his role: he cannot read deals or payments, so it answers { report: null } and he sees مش متاح',
    };
    const hidden = restricted('salesperson');
    const fieldsOf = (node: unknown): string[] =>
      Array.isArray(node) ? node.flatMap(fieldsOf) : node !== null && typeof node === 'object'
        ? Object.entries(node).flatMap(([key, value]) => (/fieldMetadataUniversalIdentifier$/i.test(key) && typeof value === 'string' ? [value] : fieldsOf(value)))
        : [];
    const shown = [MARKET.page, REPORTS.money.page].flatMap((page) =>
      (manifest.pageLayouts ?? []).find((l) => l.universalIdentifier === page)!.tabs!.flatMap((tab) => tab.widgets ?? []),
    );

    expect(shown.length).toBeGreaterThan(0);
    const leaks = shown
      .filter((w) => access('salesperson', w.objectUniversalIdentifier!) !== 'none')
      .filter((w) => !fieldsOf(w.configuration).some((field) => hidden.has(field)))
      .filter((w) => !(w.title in SALESPERSON_MAY_SEE_WIDGET))
      .map((w) => w.title);
    expect(leaks).toEqual([]);
    // #117: the outsider reads listings, properties and areas too; he gets no more of these pages than the salesperson.
    const outsiderHidden = restricted('outsider');
    const outsiderLeaks = shown
      .filter((w) => access('outsider', w.objectUniversalIdentifier!) !== 'none')
      .filter((w) => !fieldsOf(w.configuration).some((field) => outsiderHidden.has(field)))
      .filter((w) => !(w.title in SALESPERSON_MAY_SEE_WIDGET))
      .map((w) => w.title);
    expect(outsiderLeaks).toEqual([]);

    const money = (manifest.pageLayouts ?? []).find((l) => l.universalIdentifier === REPORTS.money.page)!.tabs!.flatMap((tab) => tab.widgets ?? []);
    for (const widget of money) expect(access('partner', widget.objectUniversalIdentifier!), widget.title).not.toBe('none');
  });
});
