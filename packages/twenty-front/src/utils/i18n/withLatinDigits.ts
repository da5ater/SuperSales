// Al-Amin shows Latin digits (0123) in every language: ar-SA alone would give
// Arabic-Indic digits (٠١٢٣) in every number Lingui and Intl format.
export const withLatinDigits = (locale: string) => `${locale}-u-nu-latn`;
