// SPDX-License-Identifier: MPL-2.0
//
// Test doubles: a scripted language model and an in-memory GitHub.

import { openDatabase } from '../src/db/database';
import type { CreatedItem, FileChange, GitHubClient, IssueSummary } from '../src/github/types';
import { ISSUE_SYSTEM, REPLY_SYSTEM } from '../src/prompts/drafts';
import { DUPLICATE_SYSTEM, LANGUAGE_SYSTEM, TRIAGE_SYSTEM } from '../src/prompts/triage';
import type { LLMCompleteOptions, LLMProvider } from '../src/types';

export const memoryDb = () => openDatabase(':memory:');

type Answer = string | object | ((opts: LLMCompleteOptions) => string | object);

/**
 * A fake language model. Answers are picked by which prompt is being asked
 * (triage, issue draft, reply, ...). Every call is recorded for inspection.
 */
export class ScriptedLLM implements LLMProvider {
  calls: LLMCompleteOptions[] = [];
  constructor(private readonly answers: Partial<Record<PromptKind, Answer | Answer[]>>) {}

  async complete(opts: LLMCompleteOptions): Promise<string> {
    this.calls.push(structuredClone(opts));
    const kind = promptKind(opts.system);
    // The duplicate check defaults to "no duplicate", so tests only script it when it matters.
    const entry =
      this.answers[kind] ?? (kind === 'duplicate' ? { duplicateOfIssue: null } : undefined);
    if (entry === undefined) throw new Error(`ScriptedLLM has no answer for "${kind}"`);
    let answer: Answer;
    if (Array.isArray(entry)) {
      const used = this.calls.filter((c) => promptKind(c.system) === kind).length;
      answer = entry[Math.min(used - 1, entry.length - 1)]!;
    } else {
      answer = entry;
    }
    const value = typeof answer === 'function' ? answer(opts) : answer;
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  callsOf(kind: PromptKind) {
    return this.calls.filter((c) => promptKind(c.system) === kind);
  }
}

export type PromptKind =
  'triage' | 'duplicate' | 'language' | 'issue' | 'reply' | 'pick_files' | 'fix' | 'other';

export function promptKind(system: string): PromptKind {
  if (system.startsWith(TRIAGE_SYSTEM)) return 'triage';
  if (system.startsWith(DUPLICATE_SYSTEM)) return 'duplicate';
  if (system.startsWith(LANGUAGE_SYSTEM)) return 'language';
  if (system.startsWith(ISSUE_SYSTEM)) return 'issue';
  if (system.startsWith(REPLY_SYSTEM)) return 'reply';
  if (system.includes('TEND_PICK_FILES')) return 'pick_files';
  if (system.includes('TEND_DRAFT_FIX')) return 'fix';
  return 'other';
}

/** An in-memory GitHub with a default branch, a few files and some open issues. */
export class FakeGitHub implements GitHubClient {
  readonly repo = 'example/demo';
  issues: (IssueSummary & { labels: string[] })[] = [];
  branches = new Map<string, Map<string, string>>();
  pulls: { number: number; title: string; body: string; head: string; base: string }[] = [];
  commits: { branch: string; message: string; files: FileChange[] }[] = [];
  private nextNumber = 1;

  constructor(files: Record<string, string> = {}, issues: { title: string; body: string }[] = []) {
    this.branches.set('main', new Map(Object.entries(files)));
    for (const issue of issues) {
      const number = this.nextNumber++;
      this.issues.push({ ...issue, number, labels: [], url: `https://example.test/${number}` });
    }
  }

  async listOpenIssues() {
    return this.issues.map(({ number, title, body, url }) => ({ number, title, body, url }));
  }
  async getDefaultBranch() {
    return 'main';
  }
  async listFiles(ref: string) {
    const branch = this.branches.get(ref);
    if (!branch) throw new Error(`no branch ${ref}`);
    return [...branch.keys()].sort();
  }
  async readFile(path: string, ref: string) {
    return this.branches.get(ref)?.get(path) ?? null;
  }
  async createIssue(input: {
    title: string;
    body: string;
    labels: string[];
  }): Promise<CreatedItem> {
    const number = this.nextNumber++;
    const url = `https://example.test/${number}`;
    this.issues.push({ number, title: input.title, body: input.body, labels: input.labels, url });
    return { number, url };
  }
  async createBranch(name: string, fromBranch: string) {
    const base = this.branches.get(fromBranch);
    if (!base) throw new Error(`no branch ${fromBranch}`);
    if (this.branches.has(name)) throw new Error(`branch ${name} exists`);
    this.branches.set(name, new Map(base));
  }
  async commitFiles(input: { branch: string; message: string; files: FileChange[] }) {
    const branch = this.branches.get(input.branch);
    if (!branch) throw new Error(`no branch ${input.branch}`);
    for (const file of input.files) branch.set(file.path, file.content);
    this.commits.push(input);
  }
  async openDraftPullRequest(input: { title: string; body: string; head: string; base: string }) {
    const number = this.nextNumber++;
    this.pulls.push({ number, ...input });
    return { number, url: `https://example.test/pull/${number}` };
  }
}

export const triageAnswer = (overrides: Record<string, unknown> = {}) => ({
  language: 'en',
  category: 'bug',
  confidence: 0.9,
  summary: 'Events are shown in the wrong order.',
  title: 'Events list is not sorted by date',
  missingInfoQuestions: [],
  ...overrides,
});

export const issueAnswer = {
  title: 'Events list is not sorted by date',
  stepsToReproduce: ['Open the home page', 'Look at the list of events'],
  expected: 'Events are listed from the soonest to the latest.',
  actual: 'Events in different months are mixed up.',
  additionalContext: '',
};
