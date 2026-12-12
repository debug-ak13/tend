// SPDX-License-Identifier: MPL-2.0
//
// Approve and Reject remove the button the maintainer is on. Without help the browser then puts
// focus on the page itself, and the next Tab starts again from the top (seen with Narrator,
// 2026-12-11). Focus goes to the action's result instead, unless the maintainer has already
// moved it somewhere else.

import { describe, expect, it } from 'vitest';
import { returnFocusToAction } from '@/lib/focus';

function fakeDocument(active: 'body' | 'other' | 'none') {
  const focused: string[] = [];
  const body = { name: 'body' };
  const outcome = { focus: () => focused.push('outcome') };
  const doc = {
    body,
    activeElement: active === 'body' ? body : active === 'other' ? { name: 'link' } : null,
    getElementById: (id: string) => (id === 'outcome-a1' ? outcome : null),
  };
  return { doc: doc as unknown as Document, focused };
}

describe('focus after a decision', () => {
  it('moves focus from the page to the result of the decided action', () => {
    const { doc, focused } = fakeDocument('body');
    returnFocusToAction(doc, 'a1');
    expect(focused).toEqual(['outcome']);
  });

  it('also does so when nothing has focus', () => {
    const { doc, focused } = fakeDocument('none');
    returnFocusToAction(doc, 'a1');
    expect(focused).toEqual(['outcome']);
  });

  it('leaves focus alone when the maintainer has moved on', () => {
    const { doc, focused } = fakeDocument('other');
    returnFocusToAction(doc, 'a1');
    expect(focused).toEqual([]);
  });

  it('does nothing when the result region is gone, for example after leaving the page', () => {
    const { doc, focused } = fakeDocument('body');
    returnFocusToAction(doc, 'gone');
    expect(focused).toEqual([]);
  });
});
