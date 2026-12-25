import { useFrontComponentExecutionContext } from 'twenty-sdk/front-component';

const english = {
  en: true,
  dir: 'ltr',
  locale: 'en',
  t: (_arabic: string, translation: string) => translation,
} as const;

const arabic = {
  en: false,
  dir: 'rtl',
  locale: 'ar-EG-u-nu-latn',
  t: (source: string, _translation: string) => source,
} as const;

export const useOfficeLanguage = () => {
  const locale = useFrontComponentExecutionContext((context) =>
    'locale' in context ? context.locale : undefined,
  );

  return locale === 'en' ? english : arabic;
};
