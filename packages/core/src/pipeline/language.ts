// SPDX-License-Identifier: MPL-2.0
//
// A cheap, deterministic sanity check for the language the model reports. Small models
// sometimes name the wrong language (a measured 3B run called English and German reports
// "el"), and the reply to the reporter is written in that language, so a wrong answer is
// costly. The writing system of the text cannot tell English from German, but it can tell
// that an answer of "el" for a text with no Greek letters is wrong.

export type Script = 'greek' | 'cyrillic' | 'arabic' | 'hebrew' | 'latin' | 'other';

const SCRIPT_TESTS: [Script, RegExp][] = [
  ['greek', /\p{Script=Greek}/u],
  ['cyrillic', /\p{Script=Cyrillic}/u],
  ['arabic', /\p{Script=Arabic}/u],
  ['hebrew', /\p{Script=Hebrew}/u],
  ['latin', /\p{Script=Latin}/u],
];

/** How many letters of the text are in each writing system. */
function letterCounts(text: string): Map<Script, number> {
  const counts = new Map<Script, number>();
  for (const char of text) {
    if (!/\p{L}/u.test(char)) continue;
    const script = SCRIPT_TESTS.find(([, test]) => test.test(char))?.[0] ?? 'other';
    counts.set(script, (counts.get(script) ?? 0) + 1);
  }
  return counts;
}

/**
 * A script counts as "used" by the text when at least this share of its letters are in it.
 * Not a majority: bug reports often quote English error messages, URLs or code, and a Greek
 * report with a long English stack trace is still a Greek report.
 */
const MEANINGFUL_SHARE = 0.2;

function scriptsUsed(text: string): Set<Script> {
  const counts = letterCounts(text);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return new Set(
    [...counts].filter(([, n]) => n / total >= MEANINGFUL_SHARE).map(([script]) => script),
  );
}

/** The writing system most letters of the text use, or undefined for text without letters. */
export function dominantScript(text: string): Script | undefined {
  const counts = letterCounts(text);
  let best: Script | undefined;
  for (const [script, count] of counts) {
    if (best === undefined || count > counts.get(best)!) best = script;
  }
  return best;
}

const LANGUAGE_SCRIPTS: Record<string, Script> = {
  el: 'greek',
  ru: 'cyrillic',
  uk: 'cyrillic',
  bg: 'cyrillic',
  sr: 'cyrillic',
  mk: 'cyrillic',
  be: 'cyrillic',
  ar: 'arabic',
  fa: 'arabic',
  ur: 'arabic',
  he: 'hebrew',
  yi: 'hebrew',
  en: 'latin',
  de: 'latin',
  fr: 'latin',
  es: 'latin',
  it: 'latin',
  pt: 'latin',
  nl: 'latin',
  pl: 'latin',
  ro: 'latin',
  tr: 'latin',
  sq: 'latin',
  sv: 'latin',
  da: 'latin',
  no: 'latin',
  fi: 'latin',
  cs: 'latin',
  sk: 'latin',
  hr: 'latin',
  sl: 'latin',
  hu: 'latin',
  lt: 'latin',
  lv: 'latin',
  et: 'latin',
  id: 'latin',
  ms: 'latin',
  vi: 'latin',
  sw: 'latin',
  tl: 'latin',
};

/**
 * True when the language code is plausible for the text: either we do not know the
 * language's script (no opinion), or a meaningful share of the text is written in it.
 */
export function languageFitsText(code: string, text: string): boolean {
  const expected = LANGUAGE_SCRIPTS[code.split('-')[0]!];
  const used = scriptsUsed(text);
  if (!expected || used.size === 0 || (used.size === 1 && used.has('other'))) return true;
  return used.has(expected);
}

/** Scripts written by one common language only, so the script alone names the language. */
const SCRIPT_DEFAULT_LANGUAGE: Partial<Record<Script, string>> = {
  greek: 'el',
  arabic: 'ar',
  hebrew: 'he',
};

/**
 * Last-resort language when the model's answers do not fit the text: the language of a
 * single-language script the text uses, or else English, the project's working language.
 */
export function fallbackLanguage(text: string): string {
  for (const script of scriptsUsed(text)) {
    const language = SCRIPT_DEFAULT_LANGUAGE[script];
    if (language) return language;
  }
  return 'en';
}

/**
 * The `lang` to put on a piece of model-written text shown on an English page: the first
 * candidate language written in the script most of the text's letters use, or undefined when
 * that is English or nothing fits (the text then inherits the page's `lang="en"`). Screen
 * readers pick their voice from `lang` (WCAG 3.1.2), and the model does not always write in the
 * language asked for: a summary meant to be English can come back in Greek.
 *
 * A language whose script is not in the table (Chinese, Japanese, Hindi...) fits only text
 * whose letters are mostly in scripts the table does not know either. Only the script is
 * checked, so English and German look alike: list the language the text is meant to be in
 * first.
 */
export function textLanguage(
  text: string,
  ...candidates: (string | undefined)[]
): string | undefined {
  const main = dominantScript(text);
  if (main === undefined) return undefined;
  for (const code of candidates) {
    if (!code) continue;
    const base = code.split('-')[0]!;
    if ((LANGUAGE_SCRIPTS[base] ?? 'other') === main) return base === 'en' ? undefined : code;
  }
  return undefined;
}
