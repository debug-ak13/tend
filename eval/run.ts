// SPDX-License-Identifier: MPL-2.0
//
// Run Tend's real triage pipeline against the configured language model and score it.
//
//   npm run eval                      # all cases
//   npm run eval -- el-vague ar-sort  # only some cases
//
// The model comes from the TEND_LLM_* environment variables, as in production. GitHub is the
// local demo-app folder (LocalGitHubClient behind the same guard): nothing leaves the machine
// except the calls to the model. Results go to eval/results/ (git-ignored).

import fs from 'node:fs';
import path from 'node:path';
import {
  createFixDrafter,
  createProviderFromEnv,
  createReport,
  GuardedGitHubClient,
  LocalGitHubClient,
  openDatabase,
  triageReport,
  type LLMCompleteOptions,
  type LLMProvider,
} from '@tend/core';
import { cases } from './cases';

const only = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'eval', 'results');
fs.mkdirSync(outDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const db = openDatabase(path.join(outDir, `eval-${stamp}.db`));
const local = new LocalGitHubClient(db, path.join(root, 'demo-app'));
const github = new GuardedGitHubClient(local, local.repo);
const model = createProviderFromEnv(process.env);

/** Which pipeline step a prompt belongs to, for the timing table. */
function taskOf(system: string): string {
  if (system.includes('avoid duplicate issues')) return 'duplicate';
  if (system.includes('You identify languages')) return 'language';
  if (system.includes('TEND_PICK_FILES')) return 'pick_files';
  if (system.includes('TEND_DRAFT_FIX')) return 'draft_fix';
  if (system.includes('GitHub issues')) return 'issue';
  if (system.includes('replies')) return 'reply';
  return 'triage';
}

interface Call {
  task: string;
  ms: number;
  output?: string;
  error?: string;
}
let calls: Call[] = [];

/** Wraps the real model to record each call's step, time and raw answer. */
const llm: LLMProvider = {
  async complete(opts: LLMCompleteOptions) {
    const started = Date.now();
    try {
      const output = await model.complete(opts);
      calls.push({ task: taskOf(opts.system), ms: Date.now() - started, output });
      return output;
    } catch (err) {
      calls.push({ task: taskOf(opts.system), ms: Date.now() - started, error: String(err) });
      throw err;
    }
  },
};
const fixDrafter = createFixDrafter({ llm, github });

const selected = cases.filter((c) => only.length === 0 || only.includes(c.id));
const results: Record<string, unknown>[] = [];
for (const c of selected) {
  calls = [];
  const report = createReport(db, { text: c.text, reporterContact: 'tester@example.org' });
  const started = Date.now();
  try {
    const r = await triageReport(report, { llm, github, fixDrafter });
    const got = {
      category: r.triage.category,
      language: r.language,
      duplicateOf: r.triage.duplicateOfIssue ?? null,
      status: r.status,
      actions: r.actions.map((a) => a.kind),
    };
    const pr = r.actions.find((a) => a.kind === 'open_draft_pr');
    const reply = r.actions.find(
      (a) => a.kind === 'reply_to_reporter' || a.kind === 'ask_followup',
    );
    const score = {
      category: got.category === c.expect.category,
      language: got.language === c.expect.language,
      duplicate: got.duplicateOf === c.expect.duplicateOf,
      status: c.expect.status ? got.status === c.expect.status : null,
    };
    results.push({
      id: c.id,
      expected: c.expect,
      got,
      score,
      summary: r.triage.summary,
      diff: (pr?.payload as { diff?: string } | undefined)?.diff,
      reply: (reply?.payload as { text?: string } | undefined)?.text,
      notes: r.notes,
      ms: Date.now() - started,
      calls,
    });
    const mark = (ok: boolean | null) => (ok === false ? 'WRONG' : 'ok');
    console.log(
      `${c.id}: category ${got.category} (${mark(score.category)}), language ${got.language} ` +
        `(${mark(score.language)}), duplicate ${got.duplicateOf} (${mark(score.duplicate)}), ` +
        `status ${got.status} (${mark(score.status)}), actions ${got.actions.join('+') || 'none'}, ` +
        `${Math.round((Date.now() - started) / 1000)}s`,
    );
  } catch (err) {
    results.push({
      id: c.id,
      expected: c.expect,
      error: String(err),
      ms: Date.now() - started,
      calls,
    });
    console.log(`${c.id}: ERROR ${String(err)}`);
  }
}

const file = path.join(outDir, `results-${stamp}.json`);
fs.writeFileSync(
  file,
  JSON.stringify(
    { model: process.env.TEND_LLM_MODEL, provider: process.env.TEND_LLM_PROVIDER, results },
    null,
    2,
  ),
);
console.log(`Saved ${file}`);
