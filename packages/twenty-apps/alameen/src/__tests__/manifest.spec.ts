import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { appBuild } from 'twenty-sdk/cli';
import { beforeAll, describe, expect, it } from 'vitest';

const APP_PATH = join(__dirname, '../..');
const ARABIC = /\p{Script=Arabic}/u;

// The parts of the built .twenty/output/manifest.json this test reads.
type Field = {
  universalIdentifier: string;
  name: string;
  type: string;
  label: string;
  objectUniversalIdentifier: string;
  options?: { value: string; label: string }[];
};
type Manifest = {
  application: { displayName: string };
  objects: {
    universalIdentifier: string;
    labelIdentifierFieldMetadataUniversalIdentifier: string;
    nameSingular: string;
    labelSingular: string;
    labelPlural: string;
    fields: Field[];
  }[];
  fields: Field[];
  views?: {
    name: string;
    type?: string;
    objectUniversalIdentifier: string;
    fields?: { fieldMetadataUniversalIdentifier: string }[];
  }[];
  navigationMenuItems?: { name?: string }[];
  pageLayouts?: { name: string; tabs?: Tab[] }[];
  pageLayoutTabs?: Tab[];
};
type Tab = { title: string; widgets?: { title: string }[] };

// Default fields Twenty adds to every object that the UI never shows (system columns and the
// morph relations behind the Timeline, Files, Notes and Tasks tabs, whose tab titles Twenty translates).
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

beforeAll(async () => {
  const result = await appBuild({ appPath: APP_PATH });

  if (!result.success) throw new Error(result.error.message);
  manifest = JSON.parse(
    readFileSync(join(result.data.outputDir, 'manifest.json'), 'utf8'),
  );
});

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

  // A record page's fields widget shows only the fields its view lists, so a new field left out of
  // that view would never appear on the page.
  it('lists every field of an object in its record-page fields view', () => {
    const missing: string[] = [];

    for (const view of (manifest.views ?? []).filter((v) => v.type === 'FIELDS_WIDGET')) {
      const object = manifest.objects.find((o) => o.universalIdentifier === view.objectUniversalIdentifier)!;
      const listed = new Set(view.fields?.map((f) => f.fieldMetadataUniversalIdentifier));

      for (const field of object.fields) {
        const shownElsewhere =
          field.type === 'RELATION' ||
          field.universalIdentifier === object.labelIdentifierFieldMetadataUniversalIdentifier ||
          field.name === 'deletedAt' ||
          HIDDEN_DEFAULT_FIELDS.has(field.name);

        if (!shownElsewhere && !listed.has(field.universalIdentifier)) missing.push(`${view.name}: ${field.name}`);
      }
    }

    expect(missing).toEqual([]);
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
});
