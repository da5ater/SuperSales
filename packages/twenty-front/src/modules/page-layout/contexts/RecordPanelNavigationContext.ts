import { createContext } from 'react';

export type RecordPanelNavigation = (
  ...args:
    | [trigger: HTMLElement, activate: () => void]
    | [repair: { listingId: string; control: string; mediaId: string }]
) => void;

export const RecordPanelNavigationContext =
  createContext<RecordPanelNavigation | null>(null);
