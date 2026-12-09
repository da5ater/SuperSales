import path from 'path';

const FRONT_SOURCE = path.resolve(__dirname, '../src') + path.sep;
const TWENTY_UI = `${path.sep}twenty-ui${path.sep}`;

// The CSS the logical-direction plugin rewrites: Twenty's own components, that
// is the styles wyw-in-js extracts from twenty-front/src and twenty-ui's built
// stylesheet (reached as packages/twenty-ui or its node_modules link). Every
// other stylesheet is third-party and stays as its authors wrote it.
export const alameenLogicalDirectionInclude = (file: string) =>
  file.startsWith(FRONT_SOURCE) || file.includes(TWENTY_UI);
