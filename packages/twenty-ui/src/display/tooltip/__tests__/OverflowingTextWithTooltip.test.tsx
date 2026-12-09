import { render } from '@testing-library/react';

import { OverflowingTextWithTooltip } from '@ui/display/tooltip/OverflowingTextWithTooltip';

describe('OverflowingTextWithTooltip', () => {
  it('isolates the text in a <bdi>, so a Latin name on an Arabic page reads as one run', () => {
    const { container } = render(
      <OverflowingTextWithTooltip text="Delta Homes (عينة)" />,
    );

    expect(container.querySelector('bdi')?.textContent).toBe(
      'Delta Homes (عينة)',
    );
  });

  it('isolates multiline text too', () => {
    const { container } = render(
      <OverflowingTextWithTooltip text="Delta Homes" displayedMaxRows={2} />,
    );

    expect(container.querySelector('bdi')?.textContent).toBe('Delta Homes');
  });
});
