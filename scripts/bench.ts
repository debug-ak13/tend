// SPDX-License-Identifier: MPL-2.0
//
// Measure Tend's own work on its critical paths, without a model or GitHub:
// - the database queries behind the dashboard, the report page and the audit log, at a
//   realistic and a large size;
// - the triage pipeline's own overhead, with a model that answers instantly;
// - the executor, with an in-memory GitHub.
//
//   npm run bench                 # 10,000 reports
//   npm run bench -- 50000        # another size
//
// Uses a temporary database file, deleted afterwards. Numbers depend on the machine; compare
// runs on the same machine only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  approveAction,
  countActions,
  countActionsByReport,
  createReport,
  getReport,
  getTriage,
  GuardedGitHubClient,
  listActions,
  listAuditEvents,
  listReportPage,
  LocalGitHubClient,
  openDatabase,
  reportIdsOfActions,
  runApprovedActions,
  saveTriageResult,
  triageReport,
  workerHasWork,
  type LLMCompleteOptions,
  type LLMProvider,
} from '@tend/core';

const size = Number(process.argv[2] ?? 10_000);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tend-bench-'));
const db = openDatabase(path.join(dir, 'bench.sqlite'));

function measure(name: string, runs: number, fn: () => unknown): void {
  fn(); // warm up
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)]!;
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))]!;
  console.log(
    `${name.padEnd(58)} median ${median.toFixed(2).padStart(8)} ms   p95 ${p95.toFixed(2).padStart(8)} ms`,
  );
}

async function measureAsync(name: string, runs: number, fn: () => Promise<unknown>) {
  await fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    await fn();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(
    `${name.padEnd(58)} median ${times[Math.floor(times.length / 2)]!.toFixed(2).padStart(8)} ms`,
  );
}

console.log(`Tend benchmark: ${size} reports, Node ${process.version}, ${os.cpus()[0]?.model}\n`);

// --- Fill the database: every report triaged, with three proposed actions. -------------
const fillStart = performance.now();
const ids: string[] = [];
for (let i = 0; i < size; i++) {
  const report = createReport(db, {
    text: `Report ${i}: the events list shows the market before the book swap on my phone.`,
    reporterContact: i % 3 === 0 ? `person${i}@example.org` : undefined,
  });
  saveTriageResult(db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.8,
      summary: `Events in the wrong order (${i})`,
      missingInfoQuestions: [],
    },
    detectedLanguage: 'en',
    status: 'triaged',
    actions: [
      {
        kind: 'create_issue',
        payload: { title: `Wrong order ${i}`, body: 'Body', labels: ['bug'] },
      },
      { kind: 'reply_to_reporter', payload: { language: 'en', text: 'Thanks, we logged it.' } },
      { kind: 'reply_to_reporter', payload: { language: 'en', text: 'A second draft.' } },
    ],
    notes: [],
  });
  ids.push(report.id);
}
const fillMs = performance.now() - fillStart;
console.log(
  `${'create + triage-save one report (3 actions), average'.padEnd(58)} ${(fillMs / size).toFixed(3).padStart(8)} ms`,
);
console.log(
  `Database file: ${(fs.statSync(path.join(dir, 'bench.sqlite')).size / 1e6).toFixed(1)} MB\n`,
);

const mem = (label: string) => {
  const m = process.memoryUsage();
  console.log(
    `Memory ${label}: heap ${(m.heapUsed / 1e6).toFixed(0)} MB, resident ${(m.rss / 1e6).toFixed(0)} MB`,
  );
};
mem('after filling');
const middle = ids[Math.floor(size / 2)]!;

/** The dashboard as it was: 200 reports, one triage query each, every pending action. */
function oldDashboard() {
  const reports = db.prepare('SELECT id FROM reports ORDER BY created_at DESC LIMIT 200').all() as {
    id: string;
  }[];
  for (const r of reports) getTriage(db, r.id);
  listActions(db, { status: 'pending' });
  listActions(db, { status: 'approved' });
}

/** The dashboard now: one page with triage, counts instead of whole action lists. */
function newDashboard() {
  const page = listReportPage(db, { limit: 50 });
  countActions(db, 'pending');
  countActionsByReport(
    db,
    'pending',
    page.items.map((r) => r.id),
  );
  workerHasWork(db);
}

measure('dashboard, before: 200 reports, N+1 triage, all pending actions', 20, oldDashboard);
mem('after the old dashboard pattern');
measure('dashboard, after: page of 50 with triage, counts only', 30, newDashboard);
measure('dashboard, new: page of 50 filtered by status', 30, () => {
  listReportPage(db, { limit: 50, status: 'triaged' });
});
measure('dashboard, new: a page deep in the list (cursor)', 30, () => {
  const report = getReport(db, middle)!;
  listReportPage(db, { limit: 50, before: { createdAt: report.createdAt, id: report.id } });
});
measure('report page: report + triage + actions + its audit events', 30, () => {
  getReport(db, middle);
  getTriage(db, middle);
  const actions = listActions(db, { reportId: middle });
  listAuditEvents(db, { refIds: [middle, ...actions.map((a) => a.id)] });
});
measure('audit log page: newest 500 events, before (all actions loaded)', 20, () => {
  listAuditEvents(db, { limit: 500 });
  listActions(db);
});
measure('audit log page: newest 500 events, after (lookup of shown refs)', 30, () => {
  const events = listAuditEvents(db, { limit: 500 });
  reportIdsOfActions(
    db,
    events.map((e) => e.refId),
  );
});

// --- Pipeline overhead with an instant model. -------------------------------------------
const answers: Record<string, unknown> = {
  triage: {
    language: 'en',
    category: 'feature',
    confidence: 0.9,
    summary: 'Wants a PDF export.',
    title: 'PDF export',
    missingInfoQuestions: [],
  },
  duplicate: { duplicateOfIssue: null },
  reply: { text: 'Thanks for the idea.' },
};
const instant: LLMProvider = {
  async complete(opts: LLMCompleteOptions) {
    if (opts.system.includes('avoid duplicate issues')) return JSON.stringify(answers.duplicate);
    if (opts.system.includes('replies')) return JSON.stringify(answers.reply);
    return JSON.stringify(answers.triage);
  },
};
const local = new LocalGitHubClient(db, path.resolve(import.meta.dirname, '..', 'demo-app'));
const github = new GuardedGitHubClient(local, local.repo);
await measureAsync('triage pipeline overhead, instant model (feature request)', 30, () =>
  triageReport(
    {
      id: 'x',
      createdAt: new Date().toISOString(),
      status: 'new',
      text: 'Please add a PDF export.',
    },
    { llm: instant, github },
  ),
);

// --- Executor with the local GitHub stand-in. -----------------------------------------
const toRun = ids
  .slice(0, 200)
  .map((id) => listActions(db, { reportId: id }).find((a) => a.kind === 'create_issue')!);
for (const action of toRun) approveAction(db, action.id, 'maintainer');
const runStart = performance.now();
await runApprovedActions(db, { github });
console.log(
  `${'run one approved create_issue (local GitHub), average'.padEnd(58)} ${((performance.now() - runStart) / toRun.length).toFixed(3).padStart(8)} ms`,
);

const memory = process.memoryUsage();
console.log(
  `\nMemory: heap ${(memory.heapUsed / 1e6).toFixed(0)} MB, resident ${(memory.rss / 1e6).toFixed(0)} MB`,
);
db.close();
fs.rmSync(dir, { recursive: true, force: true });
