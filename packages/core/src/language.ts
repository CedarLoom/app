/** The languages each package ships a message catalog in. */
export type Language = 'en' | 'de';

/**
 * The first catalog language among locales in order of preference, written as BCP 47 (de-DE) or as POSIX
 * (de_DE.UTF-8) writes them; English when none names one.
 */
export const languageOf = (locales: readonly string[]): Language => {
  for (const locale of locales) {
    const language = locale.split(/[-_.@]/, 1)[0]?.toLowerCase();
    if (language === 'en' || language === 'de') return language;
  }
  return 'en';
};
