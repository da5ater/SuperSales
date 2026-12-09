import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';

import { useResizablePanel } from '@/ui/layout/resizable-panel/hooks/useResizablePanel';
import { dynamicActivate } from '~/utils/i18n/dynamicActivate';

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider i18n={i18n}>{children}</I18nProvider>
);

// Drags the right-hand edge of a 200px panel 50px to the left.
const dragRightEdgeLeft = () => {
  const onWidthChange = jest.fn();
  const { result } = renderHook(
    () =>
      useResizablePanel({
        side: 'right',
        constraints: { min: 100, max: 400 },
        currentWidth: 200,
        onWidthChange,
        onCollapse: jest.fn(),
      }),
    { wrapper },
  );

  act(() => {
    result.current.handleMouseDown({
      clientX: 500,
      preventDefault: () => {},
    } as React.MouseEvent);
  });
  act(() => {
    fireEvent.mouseMove(document, { clientX: 450 });
  });
  act(() => {
    fireEvent.mouseUp(document, { clientX: 450 });
  });

  return onWidthChange;
};

describe('useResizablePanel', () => {
  it('narrows the panel when its edge moves left, left to right', async () => {
    await act(() => dynamicActivate('en'));

    expect(dragRightEdgeLeft()).toHaveBeenCalledWith(150);
  });

  // In Arabic the edge sits on the mirrored side, so the same drag widens it.
  it('widens the panel when its mirrored edge moves left, right to left', async () => {
    await act(() => dynamicActivate('ar-SA'));

    expect(dragRightEdgeLeft()).toHaveBeenCalledWith(250);
  });
});
