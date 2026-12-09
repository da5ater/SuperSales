import { APP_LOCALES } from 'twenty-shared/translations';

// Al-Amin is an Arabic product: before sign-in, and for anyone who has not
// picked a language, the app opens in Arabic. After sign-in the workspace
// member's own locale wins.
export const ALAMEEN_DEFAULT_LOCALE: keyof typeof APP_LOCALES =
  APP_LOCALES['ar-SA'];
