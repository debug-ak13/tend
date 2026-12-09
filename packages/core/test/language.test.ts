// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { dominantScript, fallbackLanguage, languageFitsText } from '../src/pipeline/language';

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
