// SPDX-License-Identifier: MPL-2.0
//
// Applying a proposed code change. The model proposes "find this exact text, replace it with
// that" edits. We apply them in memory, refuse anything ambiguous, and build the unified diff
// the maintainer reviews. The same function is used again right before committing, so the
// committed change is exactly the reviewed one.

import { applyPatch, createTwoFilesPatch } from 'diff';
import { assertWritablePath } from '../github/guards';
import type { FileEdit } from '../schemas';

export class EditError extends Error {}

export interface AppliedEdits {
  /** New content of every changed file. */
  files: Map<string, string>;
  /** Unified diff of all changes. */
  diff: string;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/**
 * Apply edits to the given original files. Throws EditError with a plain reason if an edit
 * does not match exactly once, touches a file that was not provided, or changes nothing.
 */
export function applyEdits(originals: Map<string, string>, edits: FileEdit[]): AppliedEdits {
  if (edits.length === 0) throw new EditError('The proposed change contains no edits.');
  const current = new Map<string, string>();
  for (const edit of edits) {
    assertWritablePath(edit.path);
    const before = current.get(edit.path) ?? originals.get(edit.path);
    if (before === undefined) {
      throw new EditError(`The change edits "${edit.path}", which was not one of the files read.`);
    }
    const matches = countOccurrences(before, edit.find);
    if (matches !== 1) {
      throw new EditError(
        matches === 0
          ? `The text to replace was not found in "${edit.path}".`
          : `The text to replace appears ${matches} times in "${edit.path}"; it must be unique.`,
      );
    }
    current.set(
      edit.path,
      before.replace(edit.find, () => edit.replace),
    );
  }

  const patches: string[] = [];
  for (const [path, after] of current) {
    const before = originals.get(path)!;
    if (before === after) continue;
    const patch = createTwoFilesPatch(`a/${path}`, `b/${path}`, before, after, '', '', {
      context: 3,
    });
    // Check that the diff we show really turns the old file into the new one.
    if (applyPatch(before, patch) !== after) {
      throw new EditError(`Could not build a clean diff for "${path}".`);
    }
    patches.push(patch.replace(/^=+\n/, ''));
  }
  if (patches.length === 0) throw new EditError('The proposed edits do not change any file.');
  for (const path of [...current.keys()]) {
    if (current.get(path) === originals.get(path)) current.delete(path);
  }
  return { files: current, diff: patches.join('\n') };
}
