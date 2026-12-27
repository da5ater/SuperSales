import { createContext } from 'react';

type RecordPanelNavigation = (
  trigger: HTMLElement,
  activate: () => void,
) => void;

export const RecordPanelNavigationContext =
  createContext<RecordPanelNavigation | null>(null);
