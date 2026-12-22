import { fireEvent, render } from '@testing-library/react';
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
      <button data-testid="price-toggle">Price</button>
      {expanded && (
        <div data-testid="price-history" tabIndex={0}>
          <a href="/office">Office</a>
        </div>
      )}
    </div>
  );
};

describe('handlePriceHistoryKeyDown', () => {
  it.each(['link', 'history'])(
    'returns focus from the %s without closing the panel',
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
      const history = view.getAllByTestId('price-history')[1];
      const source = from === 'link' ? view.getAllByRole('link')[1] : history;
      source.focus();
      fireEvent.keyDown(source, { key: 'Escape' });

      expect(history.isConnected).toBe(false);
      expect(document.activeElement).toBe(view.getAllByRole('button')[1]);
      expect(panel).not.toHaveBeenCalled();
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
