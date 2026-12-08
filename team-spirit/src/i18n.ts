/**
 * Every piece of text shown in the game is an `L`: one string per language, written side by side in src/data/.
 * To add a language, add its code to `Lang` and LANGS, then fill in the new key wherever TypeScript asks for it.
 */
export type Lang = 'en' | 'fr';
export const LANGS: readonly Lang[] = ['en', 'fr'];
export type L = Record<Lang, string>;

let current: Lang = 'en';

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** The text in the current language, with {placeholders} filled from `vars`. */
export function t(text: L, vars?: Record<string, string | number>): string {
  let out = text[current] ?? text.en;
  if (vars) out = out.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole));
  // French puts a space before ? ! : ; and inside « ». Written as plain spaces in src/data/ so the text stays
  // easy to edit, they become non-breaking here so a line never starts with a lone punctuation mark.
  if (current === 'fr') out = out.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
  return out;
}
