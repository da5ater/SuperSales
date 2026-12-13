import { createHash } from 'node:crypto';

// The fixed id of a sample row, from its feature and row name: sampleId('nurture', 'quietOwner'). A new seed
// row takes one of these instead of a hand-picked id(<block>, <row>) number, so two pieces adding rows at
// once never pick the same block and their seed.mjs lines merge without a conflict (#166). The ids
// stay sample ids (prefix a1a00000) and live in their own range (8th group 9000), apart from the numbered ones
// the existing rows keep: a row's id never changes, or a stack would seed it a second time.
export const sampleId = (feature, row) => {
  if (!/^[a-z][a-z0-9-]*$/.test(feature) || !/^[A-Za-z][A-Za-z0-9-]*$/.test(row)) {
    throw new Error(`sampleId('${feature}', '${row}'): use a kebab-case feature and a plain row name`);
  }
  const hash = createHash('sha256').update(`alameen-sample:${feature}:${row}`).digest('hex');
  return `a1a00000-0000-4000-9000-${hash.slice(0, 12)}`;
};
