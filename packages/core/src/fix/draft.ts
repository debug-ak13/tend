// SPDX-License-Identifier: MPL-2.0
//
// Drafting a code fix for a bug report. Two model calls:
//   1. pick up to 5 relevant files from the repository's file list,
//   2. propose exact find-and-replace edits to those files.
// The edits are applied in memory and turned into a diff. If anything does not fit, no pull
// request is proposed and the reason is written to the audit log.

import { randomBytes } from 'node:crypto';
import { GitHubGuardError, type GitHubClient } from '../github/types';
import { completeJson } from '../llm/json';
import type { FixDrafter } from '../pipeline/triage';
import { UNTRUSTED_RULES, untrusted } from '../prompts/untrusted';
import { filePickOutputSchema, fixOutputSchema, type OpenDraftPrPayload } from '../schemas';
import type { LLMProvider } from '../types';
import { applyEdits, EditError } from './edits';

const MAX_FILE_LIST = 400;
const MAX_FILE_BYTES = 30_000;
const TEXT_FILE =
  /\.(m?[jt]sx?|cjs|json|html?|css|scss|md|txt|py|rb|go|rs|java|kt|php|ya?ml|toml|sh|vue|svelte)$/i;
const SKIP_FILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.github\/.*)$/i;

export const PICK_FILES_SYSTEM = `You are Tend, an assistant that helps volunteer maintainers fix bugs. (task: TEND_PICK_FILES)

${UNTRUSTED_RULES}

You get a bug description and the list of files in the repository. Pick the files (at most 5) that most likely contain the code to change, plus the test file for that code if there is one. Only use paths from the list.
Return: { "paths": ["path/one.js", "..."] }`;

export const DRAFT_FIX_SYSTEM = `You are Tend, an assistant that helps volunteer maintainers fix bugs. (task: TEND_DRAFT_FIX)

${UNTRUSTED_RULES}

You get a bug description and the content of some files. Propose the SMALLEST change that fixes the bug. If you can, also add or adjust a test that would have caught it.
Express the change as edits. Each edit has:
- "path": one of the files you were given,
- "find": text copied EXACTLY from that file (including spaces and line breaks), long enough to appear only once,
- "replace": the new text.
Do not change unrelated code. Do not touch CI or build configuration.
If you are not confident you can fix it from these files, set "canFix" to false and explain why.
Return: { "canFix": true, "explanation": "<two or three plain sentences for the maintainer>", "edits": [ ... ] }`;

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'bug'
  );
}

/** Test files by common naming conventions. Exported for tests. */
export function isTestFile(path: string): boolean {
  return (
    /(^|\/)(test|tests|__tests__|spec|specs)\//.test(path) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(path) ||
    /(^|\/)test_[^/]+\.py$|_test\.(py|go)$/.test(path)
  );
}

export function createFixDrafter(deps: { llm: LLMProvider; github: GitHubClient }): FixDrafter {
  return {
    async draftFix({ triage, issue }) {
      const base = await deps.github.getDefaultBranch();
      const allFiles = (await deps.github.listFiles(base)).filter(
        (path) => TEXT_FILE.test(path) && !SKIP_FILE.test(path),
      );
      if (allFiles.length === 0) {
        return {
          payload: null,
          note: 'No fix proposed: the repository has no source files Tend can read.',
        };
      }

      const bug = `Title: ${issue.title}\nSummary: ${triage.summary}\nExpected: ${issue.expected}\nActual: ${issue.actual}\nSteps:\n${issue.stepsToReproduce.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;

      const picked = await completeJson(deps.llm, {
        system: PICK_FILES_SYSTEM,
        user: `The bug (from a user report):\n${untrusted('bug', bug).text}\n\nFiles in the repository:\n${untrusted('file_list', allFiles.slice(0, MAX_FILE_LIST).join('\n')).text}\n\nReturn the JSON object now.`,
        schema: filePickOutputSchema,
        maxTokens: 400,
      });
      const paths = [...new Set(picked.paths)].filter((p) => allFiles.includes(p)).slice(0, 5);
      if (paths.length === 0) {
        return {
          payload: null,
          note: 'No fix proposed: the model did not pick any existing file.',
        };
      }

      const originals = new Map<string, string>();
      for (const path of paths) {
        const content = await deps.github.readFile(path, base);
        if (content !== null && content.length <= MAX_FILE_BYTES) originals.set(path, content);
      }
      if (originals.size === 0) {
        return { payload: null, note: 'No fix proposed: the picked files could not be read.' };
      }

      const fileBlocks = [...originals]
        .map(([path, content]) => `File: ${path}\n${untrusted('file', content).text}`)
        .join('\n\n');
      const fix = await completeJson(deps.llm, {
        system: DRAFT_FIX_SYSTEM,
        user: `The bug (from a user report):\n${untrusted('bug', bug).text}\n\n${fileBlocks}\n\nReturn the JSON object now.`,
        schema: fixOutputSchema,
        maxTokens: 3000,
      });
      if (!fix.canFix || fix.edits.length === 0) {
        return {
          payload: null,
          note: `No fix proposed: the model was not confident (${fix.explanation || 'no reason given'}).`,
        };
      }

      // A "fix" that only edits tests cannot fix the bug, and can hide it: in a measured run
      // a small model changed a test's expected value so the broken code would pass.
      if (fix.edits.every((edit) => isTestFile(edit.path))) {
        return {
          payload: null,
          note: 'No fix proposed: the model only changed test files, which cannot fix the bug.',
        };
      }

      let diff: string;
      try {
        diff = applyEdits(originals, fix.edits).diff;
      } catch (err) {
        if (err instanceof EditError || err instanceof GitHubGuardError) {
          return { payload: null, note: `No fix proposed: ${(err as Error).message}` };
        }
        throw err;
      }

      // A fix may also change tests (for example to add one), but a changed test can just as
      // well hide the bug, so say so where the maintainer will see it.
      const testFiles = [...new Set(fix.edits.map((e) => e.path).filter(isTestFile))];
      const testWarning =
        testFiles.length > 0
          ? ` Warning: it also changes tests (${testFiles.join(', ')}); check they were not weakened.`
          : '';

      const payload: OpenDraftPrPayload = {
        title: `Fix: ${issue.title}`.slice(0, 200),
        body: `${fix.explanation || 'Proposed fix.'}\n\n---\n_Drafted by Tend and approved by a maintainer. Tend has not run the tests: please review and test before merging._`,
        branchName: `tend/fix-${slug(issue.title)}-${randomBytes(3).toString('hex')}`,
        explanation: `${fix.explanation}${testWarning}`.trim().slice(0, 2000),
        edits: fix.edits,
        diff,
      };
      return {
        payload,
        note: `Fix proposed: changes ${[...new Set(fix.edits.map((e) => e.path))].join(', ')}.${testWarning}`,
      };
    },
  };
}
