import { render, screen } from '@testing-library/react';

import { createHtmlHostWrapper } from '../createHtmlHostWrapper';

const Div = createHtmlHostWrapper('div');
const Button = createHtmlHostWrapper('button');

const disclosure = (
  open: boolean,
  { disabled = false, marked = true, key = 'original' } = {},
) => (
  <>
    <button>Other row</button>
    <Button key={key} aria-expanded={open} disabled={disabled}>
      Review
    </Button>
    {open && (
      <Div className={marked ? 'restore-disclosure-focus' : undefined}>
        <input />
      </Div>
    )}
  </>
);

describe('disclosure focus', () => {
  it('returns to the same opener on each dismissal without scrolling', async () => {
    const { rerender } = render(disclosure(true));
    const opener = screen.getByText('Review');
    const focus = jest.spyOn(opener, 'focus');

    for (let i = 0; i < 2; i++) {
      rerender(disclosure(true));
      screen.getByRole('textbox').focus();
      rerender(disclosure(false));
      await Promise.resolve();

      expect(document.activeElement).toBe(opener);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    }
  });

  it.each(['before', 'after'])(
    'respects focus moved %s dismissal',
    async (when) => {
      const { rerender } = render(disclosure(true));
      const other = screen.getByText('Other row');
      screen.getByRole('textbox').focus();
      if (when === 'before') other.focus();
      rerender(disclosure(false));
      if (when === 'after') other.focus();
      await Promise.resolve();

      expect(document.activeElement).toBe(other);
    },
  );

  it.each([{ disabled: true }, { key: 'replacement' }, { marked: false }])(
    'leaves focus alone for %o',
    async (options) => {
      const { rerender } = render(disclosure(true, { marked: options.marked }));
      screen.getByRole('textbox').focus();
      rerender(disclosure(false, options));
      await Promise.resolve();

      expect(document.activeElement).toBe(document.body);
    },
  );
});
