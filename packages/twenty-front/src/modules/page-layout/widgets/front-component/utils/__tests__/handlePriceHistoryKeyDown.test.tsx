import { fireEvent, render, within } from '@testing-library/react';
import { useState } from 'react';

import { handlePriceHistoryKeyDown } from '@/page-layout/widgets/front-component/utils/handlePriceHistoryKeyDown';

const PriceSources = () => {
  const [expanded, setExpanded] = useState(true);

  return (
    <div
      data-testid="price-sources"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setExpanded(false);
        }
      }}
    >
      <a href="/property">Property</a>
      <button data-testid="price-toggle">Price</button>
      <button>Refresh</button>
      {expanded && (
        <div data-testid="price-history" tabIndex={0}>
          <a href="/office">Office</a>
        </div>
      )}
    </div>
  );
};

describe('handlePriceHistoryKeyDown', () => {
  it.each(['Office', 'history', 'Price', 'Refresh', 'Property'])(
    'handles Escape from %s locally and lets the next Escape reach the panel',
    (from) => {
      const panel = jest.fn();
      const view = render(
        <div onKeyDown={panel}>
          <div onKeyDown={handlePriceHistoryKeyDown}>
            <PriceSources />
            <PriceSources />
          </div>
        </div>,
      );
      const summary = within(view.getAllByTestId('price-sources')[1]);
      const toggle = summary.getByTestId('price-toggle');
      const history = summary.getByTestId('price-history');
      const source = from === 'history' ? history : summary.getByText(from);
      source.focus();
      fireEvent.keyDown(source, { key: 'Escape' });

      expect(history.isConnected).toBe(false);
      expect(document.activeElement).toBe(toggle);
      expect(panel).not.toHaveBeenCalled();

      fireEvent.keyDown(toggle, { key: 'Escape' });
      expect(panel).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves editors and other keys alone', () => {
    const panel = jest.fn();
    const view = render(
      <div onKeyDown={panel}>
        <div onKeyDown={handlePriceHistoryKeyDown}>
          <div data-testid="price-sources">
            <button data-testid="price-toggle">Price</button>
            <div data-testid="price-history">
              <input />
              <a href="/office">Office</a>
            </div>
          </div>
        </div>
      </div>,
    );
    const editor = view.getByRole('textbox');
    editor.focus();
    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(document.activeElement).toBe(editor);
    const link = view.getByRole('link');
    link.focus();
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(document.activeElement).toBe(link);
    expect(panel).toHaveBeenCalledTimes(2);
  });
});
