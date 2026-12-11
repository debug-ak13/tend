// SPDX-License-Identifier: MPL-2.0
//
// The worker loop: stopping cleanly, and running a failed action again after a maintainer
// asks for it.

import { describe, expect, it } from 'vitest';
import type { Db } from '../src/db/database';
import { runApprovedActions } from '../src/executor';
import type { GitHubClient } from '../src/github/types';
import {
  approveAction,
  createReport,
  getAction,
  getReport,
  listAuditEvents,
  rejectReport,
  retryFailedAction,
  saveTriageResult,
} from '../src/store';
import { runWorkerOnce, startWorker } from '../src/worker';
import { FakeGitHub, memoryDb, ScriptedLLM, triageAnswer } from './helpers';

/** One report with one approved create_issue action. */
function approvedIssue(db: Db) {
  const report = createReport(db, { text: 'The list is in the wrong order.' });
  const [action] = saveTriageResult(db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.9,
      summary: 'Wrong order',
      missingInfoQuestions: [],
    },
    detectedLanguage: 'en',
    status: 'triaged',
    actions: [{ kind: 'create_issue', payload: { title: 'Wrong order', body: 'B', labels: [] } }],
    notes: [],
  });
  approveAction(db, action!.id, 'maintainer');
  return { report, action: action! };
}

/** A GitHub whose createIssue fails until `healthy` is set. */
class FlakyGitHub extends FakeGitHub {
  healthy = false;
  override async createIssue(input: { title: string; body: string; labels: string[] }) {
    if (!this.healthy) throw new Error('GitHub answered 502 Bad Gateway');
    return super.createIssue(input);
  }
}

describe('retrying a failed action', () => {
  it('runs the action again after a maintainer asks, and reopens the report meanwhile', async () => {
    const db = memoryDb();
    const github = new FlakyGitHub();
    const { report, action } = approvedIssue(db);

    await runApprovedActions(db, { github });
    expect(getAction(db, action.id)!.status).toBe('failed');
    expect(getReport(db, report.id)!.status).toBe('done');

    retryFailedAction(db, action.id, 'maintainer');
    expect(getAction(db, action.id)!.status).toBe('approved');
    expect(getReport(db, report.id)!.status).toBe('triaged');

    github.healthy = true;
    await runApprovedActions(db, { github });
    const done = getAction(db, action.id)!;
    expect(done.status).toBe('executed');
    expect(done.error).toBeUndefined();
    expect(github.issues).toHaveLength(1);
    expect(getReport(db, report.id)!.status).toBe('done');

    const events = listAuditEvents(db, { refIds: [action.id] }).map((e) => e.event);
    expect(events).toEqual([
      'action.executed',
      'action.execution_started',
      'action.retry_requested',
      'action.failed',
      'action.execution_started',
      'action.approved',
      'action.proposed',
    ]);
    const retry = listAuditEvents(db, { refIds: [action.id] }).find(
      (e) => e.event === 'action.retry_requested',
    )!;
    expect(retry.actor).toBe('maintainer');
    expect(retry.details).toMatchObject({ previousError: 'GitHub answered 502 Bad Gateway' });
  });

  it('refuses actions that are not failed, so nothing can run twice or skip approval', async () => {
    const db = memoryDb();
    const { action } = approvedIssue(db);
    expect(() => retryFailedAction(db, action.id, 'maintainer')).toThrow(/only failed/);
    await runApprovedActions(db, { github: new FakeGitHub() });
    expect(getAction(db, action.id)!.status).toBe('executed');
    expect(() => retryFailedAction(db, action.id, 'maintainer')).toThrow(/only failed/);
    expect(() => retryFailedAction(db, 'missing', 'maintainer')).toThrow(/not found/);
  });

  it('refuses actions of a rejected report', async () => {
    const db = memoryDb();
    const { report, action } = approvedIssue(db);
    await runApprovedActions(db, { github: new FlakyGitHub() });
    rejectReport(db, report.id, 'maintainer');
    expect(() => retryFailedAction(db, action.id, 'maintainer')).toThrow(/rejected/);
  });
});

describe('stopping the worker', () => {
  it('starts no new action once stopping, and skips triage', async () => {
    const db = memoryDb();
    const first = approvedIssue(db);
    const second = approvedIssue(db);
    createReport(db, { text: 'Another report waiting for triage.' });
    const llm = new ScriptedLLM({ triage: triageAnswer() });

    let stopping = false;
    const github: GitHubClient = new (class extends FakeGitHub {
      override async createIssue(input: { title: string; body: string; labels: string[] }) {
        stopping = true; // the stop signal arrives while the first action runs
        return super.createIssue(input);
      }
    })();
    const summary = await runWorkerOnce(
      { db, llm, github, config: { workerPollMs: 1000 } },
      () => {},
      () => stopping,
    );
    expect(summary).toEqual({ triaged: 0, executed: 1 });
    expect(getAction(db, first.action.id)!.status).toBe('executed');
    // Never claimed, so it simply runs on the next start; it is not marked failed.
    expect(getAction(db, second.action.id)!.status).toBe('approved');
    expect(llm.calls).toHaveLength(0);
  });

  it('stop() waits for the step in progress to finish', async () => {
    const db = memoryDb();
    const { action } = approvedIssue(db);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const github = new (class extends FakeGitHub {
      override async createIssue(input: { title: string; body: string; labels: string[] }) {
        await gate;
        return super.createIssue(input);
      }
    })();
    const stop = startWorker(
      { db, llm: new ScriptedLLM({}), github, config: { workerPollMs: 60_000 } },
      () => {},
    );
    // Let the first pass claim the action and wait inside createIssue.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const stopped = stop(5_000);
    release();
    expect(await stopped).toBe('finished');
    expect(getAction(db, action.id)!.status).toBe('executed');
  });

  it('stop() gives up after the wait and reports it', async () => {
    const db = memoryDb();
    approvedIssue(db);
    const github = new (class extends FakeGitHub {
      override async createIssue(): Promise<never> {
        return new Promise(() => {}); // never answers
      }
    })();
    const stop = startWorker(
      { db, llm: new ScriptedLLM({}), github, config: { workerPollMs: 60_000 } },
      () => {},
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await stop(20)).toBe('timed_out');
  });
});
