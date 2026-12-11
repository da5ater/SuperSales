import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';

import { useResizablePanel } from '@/ui/layout/resizable-panel/hooks/useResizablePanel';
import { dynamicActivate } from '~/utils/i18n/dynamicActivate';

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider i18n={i18n}>{children}</I18nProvider>
);

// Drags the edge of a 200px panel from x=500 to x=500+deltaX.
const dragEdge = (side: 'left' | 'right', deltaX: number) => {
  const onWidthChange = jest.fn();
  const { result } = renderHook(
    () =>
      useResizablePanel({
        side,
        constraints: { min: 100, max: 400, default: 200 },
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
    fireEvent.mouseMove(document, { clientX: 500 + deltaX });
  });
  act(() => {
    fireEvent.mouseUp(document, { clientX: 500 + deltaX });
  });

  return onWidthChange;
};

const dragRightEdgeLeft = () => dragEdge('right', -50);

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

  // The side panel's edge is side="left": in Arabic it sits on the right of
  // the panel, so dragging it right widens the panel.
  it('widens the side panel when its mirrored edge moves right, right to left', async () => {
    await act(() => dynamicActivate('ar-SA'));

    expect(dragEdge('left', 50)).toHaveBeenCalledWith(250);
  });
});
