// Languages by their codes, for speech, captions and translations.
export const validateLang = (v) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(t) ? t : '';
};
/** "nl, de fr" as a list of codes, each once. */
export const languageList = (text, most = 8) => [...new Set(String(text || '').split(/[\s,;]+/).map(validateLang).filter(Boolean))].slice(0, most);
/** The language's own name, such as Nederlands. */
export function languageName(code) {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  } catch {
    return code;
  }
}
let locale;
/** How dates and numbers of the studio are written: as in the language somebody chose, or as the browser does. */
export const uiLocale = () => locale;
export const setLocale = (code) => (locale = code);
