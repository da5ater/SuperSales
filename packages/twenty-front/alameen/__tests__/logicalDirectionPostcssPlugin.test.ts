/**
 * @jest-environment node
 */
import postcss from 'postcss';

import { logicalDirectionPostcssPlugin } from '../logicalDirectionPostcssPlugin';

const OURS = '/repo/packages/twenty-front/src/modules/ui/Button.tsx';
const THIRD_PARTY = '/repo/node_modules/react-datepicker/dist/style.css';

const rewrite = async (css: string, from = OURS) =>
  (
    await postcss([
      logicalDirectionPostcssPlugin({
        include: (file) => file.startsWith('/repo/packages/'),
      }),
    ]).process(css, { from })
  ).css;

describe('logicalDirectionPostcssPlugin', () => {
  it.each([
    ['margin-left: 4px', 'margin-inline-start: 4px'],
    ['padding-right: 8px', 'padding-inline-end: 8px'],
    ['border-left: 1px solid red', 'border-inline-start: 1px solid red'],
    ['border-right-color: red', 'border-inline-end-color: red'],
    ['border-top-left-radius: 4px', 'border-start-start-radius: 4px'],
    ['border-bottom-right-radius: 4px', 'border-end-end-radius: 4px'],
    ['left: 0', 'inset-inline-start: 0'],
    ['right: calc(100% - 8px)', 'inset-inline-end: calc(100% - 8px)'],
    ['text-align: left', 'text-align: start'],
    ['text-align: right', 'text-align: end'],
    ['float: right', 'float: inline-end'],
  ])('turns %s into %s', async (input, output) => {
    expect(await rewrite(`a { ${input} }`)).toBe(`a { ${output} }`);
  });

  it('splits a four-value margin whose sides differ into block and inline', async () => {
    expect(await rewrite('a { margin: 0 8px 0 var(--x, 2px) }')).toBe(
      'a { margin-block: 0 0; margin-inline: var(--x, 2px) 8px }',
    );
  });

  it('keeps a margin or padding that is the same on both sides', async () => {
    const css = 'a { margin: 0 8px; padding: 1px 2px 3px 2px }';

    expect(await rewrite(css)).toBe(css);
  });

  it('mirrors a corner radius that differs left and right', async () => {
    expect(await rewrite('a { border-radius: 4px 0 0 4px }')).toBe(
      'a { border-start-start-radius: 4px; border-start-end-radius: 0; border-end-end-radius: 0; border-end-start-radius: 4px }',
    );
  });

  it('keeps a symmetric corner radius', async () => {
    const css = 'a { border-radius: 4px } b { border-radius: 4px 4px 0 0 }';

    expect(await rewrite(css)).toBe(css);
  });

  it('keeps !important', async () => {
    expect(await rewrite('a { margin-left: 0 !important }')).toBe(
      'a { margin-inline-start: 0 !important }',
    );
  });

  it('leaves text-align center and the top and bottom sides alone', async () => {
    const css = 'a { text-align: center; margin-top: 2px; top: 0 }';

    expect(await rewrite(css)).toBe(css);
  });

  // Control: left: 50% with translateX(-50%) centers the box in either direction.
  it('keeps left and right next to a horizontal translate', async () => {
    const css =
      'a { left: 50%; transform: translateX(-50%); margin-left: 2px } b { right: 0; transform: translate(-50%, -50%) }';

    expect(await rewrite(css)).toBe(
      'a { left: 50%; transform: translateX(-50%); margin-inline-start: 2px } b { right: 0; transform: translate(-50%, -50%) }',
    );
  });

  it('still rewrites left next to a vertical-only translate', async () => {
    expect(await rewrite('a { left: 0; transform: translateY(-50%) }')).toBe(
      'a { inset-inline-start: 0; transform: translateY(-50%) }',
    );
  });

  // Control: CSS from outside our packages is never touched.
  it('leaves third-party CSS untouched', async () => {
    const css = 'a { margin-left: 4px; left: 0; text-align: left }';

    expect(await rewrite(css, THIRD_PARTY)).toBe(css);
  });

  it('reads the file from a module id with a query', async () => {
    expect(await rewrite('a { left: 0 }', `${OURS}?wyw-in-js&type=css`)).toBe(
      'a { inset-inline-start: 0 }',
    );
  });
});
