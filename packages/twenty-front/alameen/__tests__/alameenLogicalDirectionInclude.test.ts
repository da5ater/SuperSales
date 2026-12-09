/**
 * @jest-environment node
 */
import path from 'path';

import { alameenLogicalDirectionInclude } from '../alameenLogicalDirectionInclude';

const PACKAGES = path.resolve(__dirname, '../../..');
const ROOT = path.resolve(PACKAGES, '..');

describe('alameenLogicalDirectionInclude', () => {
  it.each([
    'twenty-front/src/modules/ui/layout/Page.wyw-in-js.css',
    'twenty-front/src/index.css',
    'twenty-ui/dist/style.css',
  ])('rewrites our %s', (file) => {
    expect(alameenLogicalDirectionInclude(path.join(PACKAGES, file))).toBe(
      true,
    );
  });

  it('reaches twenty-ui through its node_modules link', () => {
    expect(
      alameenLogicalDirectionInclude(
        path.join(ROOT, 'node_modules/twenty-ui/dist/style.css'),
      ),
    ).toBe(true);
  });

  it.each([
    'node_modules/react-datepicker/dist/react-datepicker.css',
    'node_modules/@blocknote/core/src/fonts/inter.css',
    'node_modules/react-loading-skeleton/dist/skeleton.css',
  ])('leaves third-party %s alone', (file) => {
    expect(alameenLogicalDirectionInclude(path.join(ROOT, file))).toBe(false);
  });
});
