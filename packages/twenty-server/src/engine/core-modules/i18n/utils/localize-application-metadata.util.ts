import catalog from 'src/engine/core-modules/i18n/alameen.json';

const translations: Record<string, Record<string, string>> = catalog;

export const localizeApplicationMetadata = (
  universalIdentifier: string | undefined,
  source: string,
  locale: string | undefined,
): string => {
  if (locale !== 'en' || !universalIdentifier) {
    return source;
  }

  const translation = translations[universalIdentifier]?.[source];

  return typeof translation === 'string' ? translation : source;
};
