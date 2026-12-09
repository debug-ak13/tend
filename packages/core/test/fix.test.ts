// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { applyEdits, EditError } from '../src/fix/edits';
import { createFixDrafter, isTestFile } from '../src/fix/draft';
import { FakeGitHub, issueAnswer, ScriptedLLM, triageAnswer } from './helpers';
import { issueDraftOutputSchema, triageOutputSchema } from '../src/schemas';

const source = `export function sortByDate(events) {
  return [...events].sort((a, b) => a.date.localeCompare(b.date));
}
`;
const test = `test('sorts', () => {});\n`;

describe('applyEdits', () => {
  const originals = new Map([['src/events.js', source]]);

  it('applies a unique edit and builds a diff', () => {
    const result = applyEdits(originals, [
      {
        path: 'src/events.js',
        find: 'a.date.localeCompare(b.date)',
        replace: 'parseDate(a.date) - parseDate(b.date)',
      },
    ]);
    expect(result.files.get('src/events.js')).toContain('parseDate(a.date) - parseDate(b.date)');
    expect(result.diff).toContain('--- a/src/events.js');
    expect(result.diff).toContain('+++ b/src/events.js');
    expect(result.diff).toContain(
      '-  return [...events].sort((a, b) => a.date.localeCompare(b.date));',
    );
  });

  it('refuses text that is not found or not unique', () => {
    expect(() =>
      applyEdits(originals, [{ path: 'src/events.js', find: 'nope', replace: 'x' }]),
    ).toThrow(/not found/);
    expect(() =>
      applyEdits(originals, [{ path: 'src/events.js', find: 'date', replace: 'x' }]),
    ).toThrow(/appears \d+ times/);
  });

  it('refuses files that were not read and edits that change nothing', () => {
    expect(() => applyEdits(originals, [{ path: 'other.js', find: 'a', replace: 'b' }])).toThrow(
      EditError,
    );
    expect(() =>
      applyEdits(originals, [{ path: 'src/events.js', find: 'events', replace: 'events' }]),
    ).toThrow();
  });

  it('treats $ in the replacement literally', () => {
    const result = applyEdits(originals, [
      { path: 'src/events.js', find: 'export function', replace: 'export /* $& $1 */ function' },
    ]);
    expect(result.files.get('src/events.js')).toContain('/* $& $1 */');
  });
});

describe('createFixDrafter', () => {
  const triage = { ...triageOutputSchema.parse(triageAnswer()), duplicateOfIssue: null };
  const issue = issueDraftOutputSchema.parse(issueAnswer);
  const report = { id: 'r1', createdAt: '', text: 'x', status: 'new' as const };
  const github = () =>
    new FakeGitHub({
      'src/events.js': source,
      'test/events.test.js': test,
      'package-lock.json': '{}',
      'logo.png': 'binary',
    });

  const goodFix = {
    canFix: true,
    explanation: 'Dates were compared as text. Compare them as dates instead.',
    edits: [
      {
        path: 'src/events.js',
        find: 'a.date.localeCompare(b.date)',
        replace: 'parseDate(a.date) - parseDate(b.date)',
      },
    ],
  };

  it('proposes a draft PR payload with a validated diff', async () => {
    const llm = new ScriptedLLM({
      pick_files: { paths: ['src/events.js', 'test/events.test.js', 'not/there.js'] },
      fix: goodFix,
    });
    const { payload, note } = await createFixDrafter({ llm, github: github() }).draftFix({
      report,
      triage,
      issue,
    });
    expect(note).toContain('src/events.js');
    expect(payload).not.toBeNull();
    expect(payload!.branchName).toMatch(
      /^tend\/fix-events-list-is-not-sorted-by-date-[0-9a-f]{6}$/,
    );
    expect(payload!.title).toBe('Fix: Events list is not sorted by date');
    expect(payload!.diff).toContain(
      '+  return [...events].sort((a, b) => parseDate(a.date) - parseDate(b.date));',
    );
    expect(payload!.body).toContain('Tend has not run the tests');
    // Only text source files were offered to the model.
    const fileList = llm.callsOf('pick_files')[0]!.messages[0]!.content;
    expect(fileList).toContain('src/events.js');
    expect(fileList).not.toContain('package-lock.json');
    expect(fileList).not.toContain('logo.png');
    // The file content was sent inside an untrusted block.
    expect(llm.callsOf('fix')[0]!.messages[0]!.content).toMatch(/<untrusted_file_[0-9a-f]{8}>/);
  });

  it('proposes nothing when the edit does not match the file', async () => {
    const llm = new ScriptedLLM({
      pick_files: { paths: ['src/events.js'] },
      fix: { ...goodFix, edits: [{ path: 'src/events.js', find: 'nonexistent', replace: 'x' }] },
    });
    const { payload, note } = await createFixDrafter({ llm, github: github() }).draftFix({
      report,
      triage,
      issue,
    });
    expect(payload).toBeNull();
    expect(note).toContain('not found');
  });

  it('proposes nothing when the model only edits tests', async () => {
    const llm = new ScriptedLLM({
      pick_files: { paths: ['src/events.js', 'test/events.test.js'] },
      fix: {
        ...goodFix,
        edits: [{ path: 'test/events.test.js', find: 'sortByDate', replace: 'sortByDate' + ' ' }],
      },
    });
    const { payload, note } = await createFixDrafter({ llm, github: github() }).draftFix({
      report,
      triage,
      issue,
    });
    expect(payload).toBeNull();
    expect(note).toContain('only changed test files');
  });

  it('warns when a fix also changes tests', async () => {
    const llm = new ScriptedLLM({
      pick_files: { paths: ['src/events.js', 'test/events.test.js'] },
      fix: {
        ...goodFix,
        edits: [
          ...goodFix.edits,
          { path: 'test/events.test.js', find: "test('sorts'", replace: "test('sorts dates'" },
        ],
      },
    });
    const { payload, note } = await createFixDrafter({ llm, github: github() }).draftFix({
      report,
      triage,
      issue,
    });
    expect(payload).not.toBeNull();
    expect(note).toContain('also changes tests (test/events.test.js)');
    expect(payload!.explanation).toContain('check they were not weakened');
  });

  it('recognises common test file names', () => {
    for (const path of [
      'test/a.js',
      'src/__tests__/x.tsx',
      'a.spec.ts',
      'pkg/b.test.mjs',
      'tests/test_x.py',
      'x_test.go',
    ]) {
      expect(isTestFile(path)).toBe(true);
    }
    for (const path of ['src/events.js', 'src/testing-utils.js', 'contest.js']) {
      expect(isTestFile(path)).toBe(false);
    }
  });

  it('proposes nothing when the edit targets CI configuration', async () => {
    const gh = github();
    gh.branches.get('main')!.set('.github/workflows/ci.yml', 'on: push');
    const llm = new ScriptedLLM({
      pick_files: { paths: ['src/events.js'] },
      fix: { ...goodFix, edits: [{ path: '.github/workflows/ci.yml', find: 'on', replace: 'x' }] },
    });
    const { payload, note } = await createFixDrafter({ llm, github: gh }).draftFix({
      report,
      triage,
      issue,
    });
    expect(payload).toBeNull();
    expect(note).toContain('may not write');
  });

  it('proposes nothing when the model is not confident or picks no files', async () => {
    const unsure = new ScriptedLLM({
      pick_files: { paths: ['src/events.js'] },
      fix: { canFix: false, explanation: 'Needs a design decision.', edits: [] },
    });
    expect(
      (
        await createFixDrafter({ llm: unsure, github: github() }).draftFix({
          report,
          triage,
          issue,
        })
      ).note,
    ).toContain('Needs a design decision');

    const lost = new ScriptedLLM({ pick_files: { paths: ['nowhere.js'] } });
    const result = await createFixDrafter({ llm: lost, github: github() }).draftFix({
      report,
      triage,
      issue,
    });
    expect(result.payload).toBeNull();
    expect(lost.callsOf('fix')).toHaveLength(0);
  });
});
