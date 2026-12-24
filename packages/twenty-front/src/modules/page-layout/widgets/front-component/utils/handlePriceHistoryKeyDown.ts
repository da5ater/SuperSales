import { type KeyboardEvent } from 'react';

export const handlePriceHistoryKeyDown = (event: KeyboardEvent) => {
  const { target } = event;

  if (
    event.key !== 'Escape' ||
    event.defaultPrevented ||
    !(target instanceof HTMLElement) ||
    !target.matches(
      '[data-testid="price-history"], [data-testid="area-audit"], [data-testid="comparison-list"], a[href], button',
    ) ||
    target.isContentEditable
  ) {
    return;
  }

  const summary = target.closest('[data-testid="price-sources"]');

  const audit = summary?.querySelector('[data-testid="area-audit"]');

  if (
    !summary ||
    (!audit && !summary.querySelector('[data-testid="price-history"]'))
  ) {
    return;
  }

  const toggle = summary.querySelector<HTMLButtonElement>(
    audit
      ? 'button[data-testid="area-toggle"]'
      : 'button[data-testid="price-toggle"]',
  );

  if (toggle) {
    // The worker receives Escape first, but only the host can focus the DOM button.
    event.stopPropagation();
    toggle.focus();
  }
};
