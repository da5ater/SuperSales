import { type Declaration, type PluginCreator, type Rule } from 'postcss';

// Al-Amin runs Twenty right to left. Twenty's styles are written with physical
// sides (margin-left, left: 0, text-align: left), which stay put when the page
// direction flips. This plugin rewrites them at build time into the logical
// properties that follow the direction, so Twenty's source keeps its upstream
// shape and a `git merge upstream/main` costs nothing here. In a left-to-right
// page the logical properties compute to exactly the physical ones.
//
// It rewrites only the CSS `include` accepts (Twenty's own components), never
// third-party CSS, and never `left`/`right` in a rule that also moves the box
// with translate(): that pair centers or slides the box and is direction-free.

type LogicalDirectionOptions = {
  include: (file: string) => boolean;
};

const RENAMED: Record<string, string> = {
  'margin-left': 'margin-inline-start',
  'margin-right': 'margin-inline-end',
  'padding-left': 'padding-inline-start',
  'padding-right': 'padding-inline-end',
  'border-left': 'border-inline-start',
  'border-right': 'border-inline-end',
  'border-left-width': 'border-inline-start-width',
  'border-right-width': 'border-inline-end-width',
  'border-left-color': 'border-inline-start-color',
  'border-right-color': 'border-inline-end-color',
  'border-left-style': 'border-inline-start-style',
  'border-right-style': 'border-inline-end-style',
  'border-top-left-radius': 'border-start-start-radius',
  'border-top-right-radius': 'border-start-end-radius',
  'border-bottom-left-radius': 'border-end-start-radius',
  'border-bottom-right-radius': 'border-end-end-radius',
};

const OFFSETS: Record<string, string> = {
  left: 'inset-inline-start',
  right: 'inset-inline-end',
};

const SIDE_VALUES: Record<string, Record<string, string>> = {
  'text-align': { left: 'start', right: 'end' },
  float: { left: 'inline-start', right: 'inline-end' },
  clear: { left: 'inline-start', right: 'inline-end' },
};

// top right bottom left → block (top bottom) + inline (left right).
const BOX_SHORTHANDS: Record<string, [string, string]> = {
  margin: ['margin-block', 'margin-inline'],
  padding: ['padding-block', 'padding-inline'],
  inset: ['inset-block', 'inset-inline'],
};

const TRANSLATES_HORIZONTALLY = /translate(X|3d)?\(/i;

// Splits a value on top-level whitespace, keeping calc(), var() and the like whole.
const splitValues = (value: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value.trim()) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (/\s/.test(char) && depth === 0) {
      if (current !== '') parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current !== '') parts.push(current);
  return parts;
};

const replaceWith = (decl: Declaration, pairs: [string, string][]) => {
  decl.replaceWith(
    pairs.map(([prop, value]) =>
      decl.clone({ prop, value, important: decl.important }),
    ),
  );
};

const rewriteBoxShorthand = (decl: Declaration) => {
  const [block, inline] = BOX_SHORTHANDS[decl.prop];
  const values = splitValues(decl.value);
  if (values.length !== 4 || values[1] === values[3]) return;
  const [top, right, bottom, left] = values;
  replaceWith(decl, [
    [block, `${top} ${bottom}`],
    [inline, `${left} ${right}`],
  ]);
};

// border-radius: top-left top-right bottom-right bottom-left (1 to 4 values).
const rewriteBorderRadius = (decl: Declaration) => {
  if (decl.value.includes('/')) return;
  const values = splitValues(decl.value);
  if (values.length < 2 || values.length > 4) return;
  const [topLeft, topRight, bottomRight = topLeft, bottomLeft = topRight] =
    values;
  if (topLeft === topRight && bottomLeft === bottomRight) return;
  replaceWith(decl, [
    ['border-start-start-radius', topLeft],
    ['border-start-end-radius', topRight],
    ['border-end-end-radius', bottomRight],
    ['border-end-start-radius', bottomLeft],
  ]);
};

const movesWithTranslate = (rule: Rule | undefined) =>
  rule?.some(
    (node) =>
      node.type === 'decl' &&
      (node.prop === 'translate' ||
        (node.prop === 'transform' &&
          TRANSLATES_HORIZONTALLY.test(node.value))),
  ) ?? false;

const rewriteDeclaration = (decl: Declaration) => {
  const prop = decl.prop.toLowerCase();
  if (prop in RENAMED) {
    decl.prop = RENAMED[prop];
  } else if (prop in OFFSETS) {
    if (!movesWithTranslate(decl.parent as Rule | undefined)) {
      decl.prop = OFFSETS[prop];
    }
  } else if (prop in SIDE_VALUES) {
    const value = SIDE_VALUES[prop][decl.value.trim().toLowerCase()];
    if (value !== undefined) decl.value = value;
  } else if (prop in BOX_SHORTHANDS) {
    rewriteBoxShorthand(decl);
  } else if (prop === 'border-radius') {
    rewriteBorderRadius(decl);
  }
};

export const logicalDirectionPostcssPlugin: PluginCreator<
  LogicalDirectionOptions
> = (options) => {
  if (options === undefined) {
    throw new Error('logicalDirectionPostcssPlugin needs an include option');
  }
  return {
    postcssPlugin: 'alameen-logical-direction',
    Once(root, { result }) {
      const file = (root.source?.input.file ?? result.opts.from ?? '').split(
        '?',
      )[0];
      if (!options.include(file)) return;
      root.walkDecls(rewriteDeclaration);
    },
  };
};

logicalDirectionPostcssPlugin.postcss = true;
