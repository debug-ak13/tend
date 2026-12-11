// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import {
  dominantScript,
  fallbackLanguage,
  languageFitsText,
  textLanguage,
} from '../src/pipeline/language';

describe('language sanity check', () => {
  it('finds the writing system most letters use', () => {
    expect(dominantScript('Η λίστα δείχνει λάθος σειρά (bug in v2)')).toBe('greek');
    expect(dominantScript('Пошук не знаходить подію')).toBe('cyrillic');
    expect(dominantScript('ترتيب الفعاليات غير صحيح')).toBe('arabic');
    expect(dominantScript('The footer is hard to read')).toBe('latin');
    expect(dominantScript('12345 !!!')).toBeUndefined();
  });

  it('accepts a Greek report that quotes a long English error message', () => {
    const text =
      'Όταν πατάω Αναζήτηση εμφανίζεται: TypeError: Cannot read properties of undefined ' +
      "(reading 'toLowerCase') at filterEvents (events.js:42)";
    expect(dominantScript(text)).toBe('latin');
    expect(languageFitsText('el', text)).toBe(true);
    expect(fallbackLanguage(text)).toBe('el');
    expect(fallbackLanguage('Пошук не працює')).toBe('en');
  });

  it('rejects a language whose script is not in the text, and has no opinion otherwise', () => {
    expect(languageFitsText('el', 'The search box does not work')).toBe(false);
    expect(languageFitsText('el', 'Η αναζήτηση δεν δουλεύει')).toBe(true);
    expect(languageFitsText('uk', 'Пошук не знаходить подію')).toBe(true);
    // Latin script cannot tell English from German, so both pass.
    expect(languageFitsText('en', 'Es wäre schön, wenn man drucken könnte')).toBe(true);
    // Unknown codes and texts without letters are not second-guessed.
    expect(languageFitsText('xx', 'anything')).toBe(true);
    expect(languageFitsText('el', '!!!')).toBe(true);
  });
});

describe('lang for model-written text on an English page', () => {
  it('gives a summary meant to be English the language its writing system fits', () => {
    expect(textLanguage('Events are in the wrong order', 'en', 'el')).toBeUndefined();
    expect(textLanguage('Η σειρά των εκδηλώσεων είναι λάθος', 'en', 'el')).toBe('el');
    // A few Greek words quoted in an English summary do not make it Greek.
    expect(
      textLanguage("Search for 'agora' and 'αγορα' finds nothing", 'en', 'el'),
    ).toBeUndefined();
  });

  it('gives questions meant for the reporter their language, unless they came back in English', () => {
    expect(textLanguage('Σε ποια σελίδα το είδατε;', 'el', 'en')).toBe('el');
    expect(textLanguage('Which page was it on?', 'el', 'en')).toBeUndefined();
    expect(textLanguage('Auf welcher Seite?', 'de', 'en')).toBe('de');
  });

  it('goes by the script most letters use, so a quoted English error stays Greek', () => {
    expect(
      textLanguage("Η σελίδα με τις εκδηλώσεις δείχνει 'Internal Server Error'", 'en', 'el'),
    ).toBe('el');
  });

  it('matches a language missing from the script table only to text in an unknown script', () => {
    // Reviewer's probe: these returned 'zh' and 'ja' before, so English was read in a Chinese voice.
    expect(textLanguage('Which page was it on?', 'zh', 'en')).toBeUndefined();
    expect(textLanguage('Maria', 'ja', 'en')).toBeUndefined();
    // And a Chinese summary meant to be English is no longer left to the English voice.
    expect(textLanguage('活动列表的顺序是错误的', 'en', 'zh')).toBe('zh');
  });

  it('inherits the page language when nothing is known', () => {
    expect(textLanguage('Η σειρά', undefined, 'en')).toBeUndefined();
    expect(textLanguage('Η σειρά', 'en', undefined)).toBeUndefined();
    expect(textLanguage('Text', 'en-GB')).toBeUndefined();
  });
});
